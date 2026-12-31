# New product

## Start it

You need Node 22.18 or newer, and a PostgreSQL database.

```sh
npm ci --ignore-scripts
export DATABASE_URL="postgres://user:password@localhost:5432/name"
npm run migrate
npm run dev
```

Then open http://localhost:3000.

`npm test` runs the tests.
