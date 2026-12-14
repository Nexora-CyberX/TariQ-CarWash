# Shane Carwash Website

A responsive website for Shane Carwash, planned to grow into a full-stack booking application.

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

The hero photograph is stored locally at `public/images/carwash-hero.webp`. The project continues to use plain HTML, CSS and browser JavaScript without a frontend framework.

## Local development

After cloning the repository, open the project folder in Visual Studio Code. During the initial frontend stage, open `public/index.html` in a browser or use a local development server.

## Project structure

```text
public/
  css/
  images/
    carwash-hero.webp
  icons/
  js/
docs/
```

## Important notes

- Business prices, phone numbers, address and opening hours must be confirmed before publication.
- Do not commit passwords, API keys, database credentials or customer information.
- Booking information will eventually be validated by the backend, not only by browser JavaScript.
