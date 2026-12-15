# TariQ CarWash Website

A responsive website for TariQ CarWash, planned to grow into a full-stack booking application.

## Project goals

- Introduce the carwash business and its services.
- Present confirmed service and pricing information.
- Display a gallery of carwash work.
- Let customers submit appointment requests.
- Provide contact information.
- Add a protected booking-management area in a later phase.

## Services

- Body wash
- Engine wash
- Vacuum cleaning
- Polishing and buffing
- Carpet cleaning
- Leather cleaning

## Technology

The project is being developed in stages:

1. HTML5
2. CSS3
3. Browser JavaScript
4. Git and GitHub
5. Node.js and Express.js
6. PostgreSQL
7. Testing, security and deployment

The frontend is built first. Backend and database folders will be introduced when those stages begin.

## Current status

The frontend homepage is in place with a responsive navigation menu, image-led hero section, service cards, vehicle-based price calculator, WhatsApp booking form, M-Pesa till-number copy button, opening-hours status and back-to-top control.

The hero photograph is stored locally at `public/images/hero1.jpg`. The project continues to use plain HTML, CSS and browser JavaScript without a frontend framework.

## Local development

After cloning the repository, open the project folder in Visual Studio Code. During the initial frontend stage, open `public/index.html` in a browser or use a local development server.

## Project structure

```text
public/
  css/
  images/
    hero1.jpg
  icons/
  js/
docs/
```

## Important notes

- Confirmed business details: TariQ CarWash; prices shown in the calculator; Monday to Saturday, 7:00 AM–5:00 PM Kenya time; Sunday closed; WhatsApp `0792282547`; M-Pesa Buy Goods and Services till `8085704`.
- Do not commit passwords, API keys, database credentials or customer information.
- The current booking form opens WhatsApp; it does not save bookings. Booking information must be validated and saved by the backend before this is used as a booking system.
