import logging
import requests
from pathlib import Path
from typing import Optional, Dict, Any
from urllib.parse import urljoin, quote
from .base_provider import StorageProvider

logger = logging.getLogger(__name__)

_FRIENDLY_HTTP = {
    401: "неверный логин или пароль приложения",
    402: "WebDAV недоступен на бесплатном тарифе — для Яндекса нужен Яндекс 360",
    403: "доступ запрещён: проверьте логин (полный адрес, без опечаток) и пароль приложения",
    404: "папка не найдена",
    405: "метод не разрешён сервером",
    507: "недостаточно места в облаке",
}


def explain_http_error(status_code: int, body: str = "") -> str:
    """Понятное описание HTTP-ошибки WebDAV для интерфейса."""
    hint = _FRIENDLY_HTTP.get(int(status_code))
    if hint:
        return f"HTTP {status_code}: {hint}"
    snippet = (body or "").strip().replace("\n", " ")[:120]
    return f"HTTP {status_code}" + (f": {snippet}" if snippet else "")

class WebDAVProvider(StorageProvider):
    """Провайдер для WebDAV хранилища"""
    
    def __init__(self, url: str, username: str = None, password: str = None, oauth_token: str = None):
        self.base_url = url.rstrip('/') + '/'
        self.username = username
        self.password = password
        self.oauth_token = oauth_token
        self.folder_name = "GameSync"
        
        # Определяем тип авторизации.
        # Basic имеет приоритет: OAuth поддерживает Яндекс, но Mail.ru и
        # большинство WebDAV-серверов на OAuth отвечают 403. Если остался
        # старый токен, но введены логин/пароль — используем пароль.
        if username and password:
            self.auth = (username, password)
            self.auth_header = None
        elif oauth_token:
            self.auth = None
            self.auth_header = f"OAuth {oauth_token}"
        else:
            self.auth = None
            self.auth_header = None
    
    def _get_full_path(self, path: str) -> str:
        """Получение полного пути к файлу"""
        if not path.startswith('/'):
            path = '/' + path
        return urljoin(self.base_url, quote(path.lstrip('/')))
    
    def _get_headers(self) -> Dict[str, str]:
        """Получение заголовков для запроса"""
        headers = {}
        if self.auth_header:
            headers['Authorization'] = self.auth_header
        return headers
    
    def _ensure_folder(self, folder_path: str) -> bool:
        """Создаёт папку и все её родительские папки.

        Версионированные бэкапы лежат в GameSync/<Игра>/, поэтому MKCOL
        по вложенному пути без предварительного создания GameSync вернул бы
        409 Conflict.
        """
        self.last_error_status = None
        parts = [part for part in folder_path.strip("/").split("/") if part]
        current = ""
        try:
            headers = self._get_headers()
            for part in parts:
                current = f"{current}/{part}" if current else part
                full_path = self._get_full_path(current)
                response = requests.request('MKCOL', full_path, auth=self.auth, headers=headers, timeout=10)
                # 201 — создана, 405 — уже существует, 301 — редирект на существующую
                if response.status_code not in (201, 301, 302, 405):
                    self.last_error_status = response.status_code
                    logger.warning(f"MKCOL {current}: {explain_http_error(response.status_code, response.text)}")
                    return False
            return True
        except Exception as e:
            logger.warning(f"Error ensuring folder {folder_path}: {e}")
            return False
    
    def upload_file(self, file_path: str, remote_dir: str = None, remote_name: str = None) -> Optional[str]:
        """Загрузка файла на WebDAV в папку remote_dir (по умолчанию GameSync)"""
        try:
            file_name = remote_name or Path(file_path).name
            directory = (remote_dir or self.folder_name).strip("/")
            # Создаем папку назначения, если нужно
            self._ensure_folder(directory)
            remote_file_path = f"{directory}/{file_name}"
            
            full_path = self._get_full_path(remote_file_path)
            headers = self._get_headers()
            
            with open(file_path, 'rb') as f:
                response = requests.put(full_path, data=f, auth=self.auth, headers=headers, timeout=300)
            
            if response.status_code in [201, 204]:
                logger.info(f"Uploaded file: {remote_file_path}")
                return remote_file_path  # Возвращаем путь как ID
            else:
                logger.error(f"Upload failed: {response.status_code} - {response.text}")
                return None
        except Exception as e:
            logger.error(f"Error uploading file: {e}")
            return None
    
    def download_file(self, file_id: str, save_path: str) -> bool:
        """Скачивание файла с WebDAV"""
        try:
            # file_id это путь к файлу
            full_path = self._get_full_path(file_id)
            headers = self._get_headers()
            
            response = requests.get(full_path, auth=self.auth, headers=headers, timeout=300, stream=True)
            
            if response.status_code == 200:
                Path(save_path).parent.mkdir(parents=True, exist_ok=True)
                with open(save_path, 'wb') as f:
                    for chunk in response.iter_content(chunk_size=8192):
                        f.write(chunk)
                logger.info(f"Downloaded file: {save_path}")
                return True
            else:
                logger.error(f"Download failed: {response.status_code} - {response.text}")
                return False
        except Exception as e:
            logger.error(f"Error downloading file: {e}")
            return False
    
    def find_file(self, file_name: str, folder_name: str = "GameSync") -> Optional[str]:
        """Поиск файла по имени"""
        try:
            search_path = f"{folder_name}/{file_name}"
            full_path = self._get_full_path(search_path)
            headers = self._get_headers()
            
            response = requests.head(full_path, auth=self.auth, headers=headers, timeout=10)
            
            if response.status_code == 200:
                return search_path
            return None
        except Exception as e:
            logger.error(f"Error finding file: {e}")
            return None
    
    def get_file_info(self, file_id: str) -> Optional[Dict[str, Any]]:
        """Получение информации о файле"""
        try:
            full_path = self._get_full_path(file_id)
            headers = self._get_headers()
            
            response = requests.head(full_path, auth=self.auth, headers=headers, timeout=10)
            
            if response.status_code == 200:
                return {
                    'id': file_id,
                    'name': Path(file_id).name,
                    'size': int(response.headers.get('Content-Length', 0)),
                    'modifiedTime': response.headers.get('Last-Modified', ''),
                    'createdTime': response.headers.get('Date', '')
                }
            return None
        except Exception as e:
            logger.error(f"Error getting file info: {e}")
            return None
    
    def list_files(self, folder_name: str = "GameSync") -> list:
        """Список файлов в папке. None — если листинг не удался."""
        try:
            folder_path = self._get_full_path(folder_name)
            headers = self._get_headers()
            headers["Depth"] = "1"

            # Mail.ru отвечает медленно: таймаут больше и одна повторная попытка,
            # иначе чистка «сирот» молча пропускает папку.
            response = None
            last_error = None
            for _attempt in range(2):
                try:
                    response = requests.request('PROPFIND', folder_path, auth=self.auth, headers=headers, timeout=30)
                    break
                except Exception as e:
                    last_error = e
                    logger.warning(f"PROPFIND list retry for {folder_path}: {e}")

            if response is None:
                logger.error(f"Cannot list {folder_path}: {last_error}")
                return None

            if response.status_code == 207:
                # Парсим XML ответ (упрощенный вариант)
                import xml.etree.ElementTree as ET
                root = ET.fromstring(response.content)
                files = []
                for response_elem in root.findall('.//{DAV:}response'):
                    href = response_elem.find('.//{DAV:}href')
                    if href is not None:
                        file_path = href.text
                        if file_path and not file_path.endswith('/'):
                            files.append({'name': Path(file_path).name, 'path': file_path})
                return files
            logger.warning(f"List {folder_path}: HTTP {response.status_code}")
            return None
        except Exception as e:
            logger.error(f"Error listing files: {e}")
            return None
    
    def test_connection(self) -> Dict[str, Any]:
        """Тест подключения к WebDAV"""
        try:
            # Пробуем выполнить PROPFIND на корневую папку
            headers = self._get_headers()
            # Параметр Depth передаётся через заголовок, а не как аргумент функции
            if "Depth" not in headers:
                headers["Depth"] = "0"
            response = requests.request('PROPFIND', self.base_url, auth=self.auth, headers=headers, timeout=10)

            if response.status_code not in (207, 200, 301, 302):
                return {
                    "success": False,
                    "error": explain_http_error(response.status_code, response.text),
                    "message": "Ошибка подключения",
                }

            # Чтения мало: бесплатный Яндекс отвечает 207 на корень, но любую
            # запись (MKCOL/PUT) закрывает 402. Проверяем, что папка создаётся.
            if not self._ensure_folder(self.folder_name):
                status = getattr(self, "last_error_status", None)
                return {
                    "success": False,
                    "error": explain_http_error(status) if status else "Не удалось создать папку в облаке",
                    "message": "Облако доступно только для чтения",
                }

            return {
                "success": True,
                "message": "Подключение успешно"
            }
        except Exception as e:
            logger.error(f"Connection test failed: {e}")
            return {
                "success": False,
                "error": str(e),
                "message": "Ошибка подключения"
            }

    def delete_file(self, file_id: str) -> bool:
        """Удалить файл из облака (для ротации старых версий)."""
        if not file_id:
            return False
        try:
            headers = self._get_headers()
            response = requests.delete(self._get_full_path(file_id), auth=self.auth, headers=headers, timeout=10)
            if response.status_code in (200, 204, 404):
                return True
            logger.warning(f"DELETE {file_id}: {explain_http_error(response.status_code, response.text)}")
            return False
        except Exception as e:
            logger.error(f"Error deleting {file_id}: {e}")
            return False