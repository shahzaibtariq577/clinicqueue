# ClinicQueue

A queue and token system for small clinics. It replaces paper tokens: patients follow their turn live from a link sent on WhatsApp.

**Author:** Shahzaib Tariq  
**Code:** https://github.com/shahzaibtariq577/clinicqueue

## Features

- Multiple clinics, each with separate data
- Three roles: admin, receptionist and doctor
- Patient records and daily tokens per doctor
- Pay first: the consultation fee is collected before a patient joins the doctor's queue
- Priority (normal, urgent, emergency), reorder and transfer, with a recorded reason
- Live queue updates (Socket.io) and a public tracking page with estimated wait
- Waiting-room display screen that shows no private details
- Appointments with time slots, waiting list and check-in
- Doctor screen with consultation notes, vitals, prescriptions and patient history
- Billing with receipts (PDF), refunds, expenses and daily cash closing
- WhatsApp share link
- Admin reports (daily, management, trend) with CSV export, and staff management
- Clinic settings: details, working hours, consultation time and doctor fee
- Activity log (audit trail), see below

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

407 automated tests in 29 test suites, all passing.

```
cd server
npm test
```

The tests use Jest, Supertest and an in-memory MongoDB, so they never touch real data.

## Activity Log (audit trail)

Admins get an Activity Log page (`/activity`, API `GET /api/audit-logs`) that records who did what and when: patient registration and edits, token and queue changes, appointments, payments, prescriptions (the fact that one was saved), doctor fees, staff accounts, clinic settings and logins.

- **Append-only:** entries can be created but never edited or deleted (same write-protection idea as payments).
- **Privacy by design:** only whitelisted fields are compared, so passwords, phone numbers, consultation notes and prescription contents never enter the log.
- **Before / after values** are kept for edits (for example age 30 → 31, fee 500 → 800).
- **Clinic-isolated and admin-only;** filter by action, staff member and date, 25 per page.
- A logging failure never blocks the real action (a payment still succeeds).

## License

[MIT](https://github.com/shahzaibtariq577/clinicqueue/blob/main/LICENSE) © 2026 Shahzaib Tariq
