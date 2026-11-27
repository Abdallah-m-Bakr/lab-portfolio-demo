# Laboratory Management · portfolio demo

This edition contains the React frontend and the NestJS / Prisma backend of the lab application. The public API runs in read-only mode. All records are generated examples. The PostgreSQL instance is isolated inside the demo container and is rebuilt from fixtures when replaced. The original client installation runs locally.

Deploy the backend with the included Render Blueprint or its Dockerfile. The Vite frontend expects same-origin requests under /api/v1. Point its Vercel rewrite at the backend service.
