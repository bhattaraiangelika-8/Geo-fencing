# Production image: builds the React app, then serves it + the API from Django (gunicorn).
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
COPY --from=web /web/dist frontend/dist
RUN python manage.py collectstatic --noinput
# Render sets $PORT. migrate is a no-op once the schema is current.
CMD python manage.py migrate --noinput && exec gunicorn geofence.wsgi --bind 0.0.0.0:${PORT:-8001} --workers 2 --access-logfile -
