# FillSync — Smart Form Automation & Profile Management System

> **PRJ-1 Capstone Project | BML Munjal University (5th Semester)**  
> **Team:** Bhargavesh (Lead, Backend API, Data Security) • Neal Soni (Frontend) • Mayank Verma (System Design & Frontend) • Yash Yadav • Nitin Rao

---

## 📌 Project Overview
FillSync is a comprehensive, AI-assisted form automation platform and Chrome Extension designed to eliminate repetitive data entry across job applications, university admissions, government exam portals, and travel booking platforms.

---

## 📂 Repository Structure
- **`code/`** — Complete source code & extension packages:
  - **`fillsync/`** — Main application:
    - **`users/`** — User website (React + Vite, Tailwind CSS) & backend API (Node.js/Express, AES-256 encryption, Razorpay gateway)
    - **`extension/`** — Synced copy of Chromium Manifest V3 browser extension
    - **`superadmin/`** — Administrative management dashboard
    - **`shared-database/`** — Encrypted local storage and state management
  - **`fillsync-extension/`** & **`fillsync-extension.zip`** — Primary Chrome Manifest V3 extension & downloadable package
  - **`test-form.html`** & **`run.bat`** — Test sandbox form & local startup script

---

## 🚀 Quick Start
Run from root:
```bash
.\code\run.bat
```
- **Backend:** `http://localhost:5000`
- **Frontend:** `http://localhost:5173`
