# Frontend

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 21.2.33.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

Playwright (Chromium) against the real stack, OpenAI calls included (one analysis + two answers per run):

```bash
npx playwright install chromium   # once
npm run e2e
```

Prerequisites: the `pgvector/pgvector:pg17` container running (`docker compose up -d`), and `OPENAI_API_KEY` / `JWT_SECRET` (and `DATABASE_URL` if not 5432) in the shell. The backend (`:8080`, or `BACKEND_PORT`) and `ng serve` (`:4200`) are reused when already up, started otherwise; with another `BACKEND_PORT`, run `ng serve` yourself with a proxy to that port. Each test inserts its own organizations and users with `docker exec … psql`; they stay in the local database.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
