# Laboratory Management · portfolio demo

Explore the [live dashboard](https://lab-portfolio-demo.vercel.app/) and the [visit list](https://lab-portfolio-demo.vercel.app/visits). This public portfolio edition pairs the React application with the NestJS API, Prisma schema and database migrations. The original client installation runs locally.

The Vercel deployment serves the frontend and the API on the same domain. On a cold start the function creates an isolated, in-memory PGlite database, applies the migrations, and runs [the sample data script](backend/sample.cjs). It generates eight fictional customers and visits with test names, amounts and payments. Each new function instance rebuilds that sample. The public API accepts read operations and the client’s database stays separate.

To deploy another copy on Vercel, import the repository root, select the **Other** framework preset and use the included `vercel.json`. This demo creates its own data automatically. You can verify readiness at `/api/v1/health/ready` and check the record count at `/api/v1/visits?page=1&pageSize=10`.
