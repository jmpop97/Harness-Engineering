# BackServer Backend API

## Base URL

기본: `http://0.0.0.0:8000`

## Auth (Google Forms)

Google Forms 프록시는 백엔드 서비스계정(Service Account)으로 access token을 발급해서 호출합니다.
클라이언트는 `Authorization` 헤더를 사용하지 않습니다.

필수 env (둘 중 하나)

- `GOOGLE_SERVICE_ACCOUNT_FILE` (예: `google.json`)
- `GOOGLE_SERVICE_ACCOUNT_JSON` (서비스계정 JSON 원문 문자열)

옵션 env

- `GOOGLE_FORMS_SCOPES` (comma-separated, default: `https://www.googleapis.com/auth/forms.body`)

## Endpoints

Health

- `GET /health/check`

Google Forms Proxy (upstream: `https://forms.googleapis.com`)

- `POST /google/forms` -> `POST /v1/forms`
- `GET /google/forms/{formId}` -> `GET /v1/forms/{formId}`
- `POST /google/forms/{formId}:batchUpdate` -> `POST /v1/forms/{formId}:batchUpdate`
- `POST /google/forms/{formId}:setPublishSettings` -> `POST /v1/forms/{formId}:setPublishSettings`

Google Drive Image Upload (service account)

- `POST /google/images:upload` (multipart/form-data, field name: `file`)
  - returns: `{ fileId, url, googleusercontentUrl, ... }`
  - `url` is suitable for Forms `sourceUri`

## Errors

- 서비스계정 설정이 없거나 토큰 발급 실패: `500`
