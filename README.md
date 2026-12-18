# AI Office Worker

A full-stack starter project based on the supplied AI Office Worker UI and requested stack:
- React + Vite frontend
- Python + FastAPI backend
- PostgreSQL database
- Groq LLM integration for the AI assistant

## Features included
- User registration and login (hashed passwords + JWT)
- Personal dashboard and task statistics
- Create, complete, and delete tasks
- Create and delete meetings
- Save and delete email drafts
- AI assistant endpoint using Groq
- Notifications placeholder
- Responsive dashboard layout

## Important integration status
The application stores email drafts but does **not** send real Gmail messages yet. Real Gmail inbox access and sending require Google Cloud OAuth credentials and a consent/authorization flow.
Meetings are stored in the app database. Syncing with Google Calendar requires Google OAuth credentials and Calendar API setup.
The AI assistant works after a valid Groq API key is added.
Do not put API keys in frontend files or commit `.env` files.

## Requirements
- Python 3.10+
- Node.js 20+
- PostgreSQL 14+

## 1. Create PostgreSQL database
Open pgAdmin or psql and create a database named `ai_office_worker`:

```sql
CREATE DATABASE ai_office_worker;
```

## 2. Configure backend
Open a terminal in the `backend` folder:

Windows PowerShell:
```powershell
py -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `backend/.env` and set your PostgreSQL password in `DATABASE_URL`.
Set a long random `SECRET_KEY`. Add your Groq key to `GROQ_API_KEY` if you want AI responses.

Run the API:
```powershell
uvicorn app.main:app --reload
```
API docs: http://localhost:8000/docs

## 3. Configure frontend
Open a second terminal in `frontend`:

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

Open the URL printed by Vite, normally http://localhost:5173.

## 4. First use
1. Open the frontend URL.
2. Create an account.
3. Login.
4. Create tasks and meetings.
5. Add the Groq key to `backend/.env`, restart the API, and use AI Assistant.

## API overview
- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `GET /api/dashboard`
- `GET/POST /api/tasks`
- `PATCH/DELETE /api/tasks/{task_id}`
- `GET/POST /api/meetings`
- `DELETE /api/meetings/{meeting_id}`
- `GET/POST /api/emails/drafts`
- `DELETE /api/emails/drafts/{draft_id}`
- `POST /api/ai/ask`

## Before production deployment
- Use HTTPS and a strong secret key.
- Add database migrations (Alembic), rate limiting, password reset, email verification and audit logging.
- Configure Google OAuth for Gmail and Google Calendar; request only required scopes.
- Add automated tests and production database backups.
- Configure trusted CORS origins and secrets in your hosting provider.
