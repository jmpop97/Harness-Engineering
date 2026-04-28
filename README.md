# andrej_karpathy_skills

구성 목표

- `.env`는 로컬 전용(깃 이그노어)
- 공유/샘플은 `.env.default`
- 배포는 Docker(+ MySQL)
- 백엔드는 Python, 기능은 `app/modules/*` 폴더 단위로 분리
- 프론트는 React, 기능은 `src/features/*` 폴더 단위로 분리

## 폴더 구조

`000_backServer/`

- `app/` Python 앱 코드
- `app/modules/*` 기능 단위 모듈(라우터/스키마/서비스)

`001_frontServer/`

- `src/features/*` 화면/기능 단위 모듈

`002_DB/`

- DB 초기화 스크립트(선택)

## 환경변수

- 기본: 루트의 `.env.default` 를 로드
- 로컬 오버라이드: 루트의 `.env` 를 추가로 로드(있으면 덮어씀, gitignored)

## 로컬 실행(개발)

1. 백엔드

```powershell
cd 000_backServer
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python main.py
```

2. 프론트

```powershell
cd 001_frontServer
npm install
npm run dev
```

- 프론트: `http://localhost:3000` (또는 `.env(.env.default)`의 `FRONTEND_PORT`)
- 백엔드: `http://localhost:8000/health/check`

개발 모드에서 프론트는 `/api` 요청을 백엔드로 프록시합니다.
개발 모드에서 Vite 프록시 타겟 포트는 `.env(.env.default)`의 `BACKEND_PORT`를 따라갑니다.
개발 모드에서 프론트 포트는 `.env(.env.default)`의 `FRONTEND_PORT`를 따라갑니다.

## Docker 배포

```powershell
docker compose up --build
```

- 프론트(nginx): `http://localhost:3000` (또는 `.env(.env.default)`의 `DOCKER_FRONTEND_PORT`)
- 백엔드: `http://localhost:18000/health/check` (또는 `.env(.env.default)`의 `DOCKER_BACKEND_PORT`)
- MySQL: `localhost:13306` (또는 `.env(.env.default)`의 `DOCKER_DB_PORT`)

## API

- 백엔드 API 문서: [BACKEND_API.md](/C:/Users/user/Desktop/projects/work/000_test/andrej_karpathy_skills/000_backServer/BACKEND_API.md)
- 백엔드 직접 호출: `GET /health/check`
- 프록시 경유(프론트에서 호출): `GET /api/health/check`

헬스체크 응답 예시

```json
{
  "app": "healthCheck",
  "ok": true,
  "version": "<BACKEND_VERSION>"
}
```
