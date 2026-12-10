# ClinicQueue

A queue and token system for small clinics. It replaces paper tokens: patients follow their turn live from a link sent on WhatsApp.

**Author:** Shahzaib Tariq
**Code:** https://github.com/shahzaibtariq577/clinicqueue

## Features

- Multiple clinics, each with separate data
- Three roles: admin, receptionist and doctor
- Patient records and daily tokens
- Live queue updates and a public tracking page with estimated wait
- Doctor screen with consultation notes and patient history
- WhatsApp share link
- Admin reports and staff management
- Clinic settings: details, working hours, consultation time and doctor fee

## Screenshots

### Admin overview
![Admin overview](docs/screenshots/admin.png)

### Front desk
![Front desk](docs/screenshots/reception.png)

### Doctor live queue
![Doctor live queue](docs/screenshots/doctor.png)

### Patient tracking page
![Patient tracking page](docs/screenshots/tracking.png)

## Tech stack

TypeScript, React, Vite, Node.js, Express, MongoDB (Mongoose), Socket.io, JWT, Zod, Jest and Supertest.

## Run it on your computer

You need Node.js 20 or newer and a MongoDB connection string.

Server:

```
cd server
npm install
copy .env.example .env
npm run dev
```

Fill in `MONGO_URI` and `JWT_SECRET` in `.env`.

Client, in a second terminal:

```
cd client
npm install
npm run dev
```

Open http://localhost:5173 and register your clinic.

## Tests

180+ automated tests.

```
cd server
npm test
```

## License

[MIT](LICENSE) © 2026 Shahzaib Tariq
