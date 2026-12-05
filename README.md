# FillSync — Smart Form Automation & Profile Management System

> **PRJ-1 Capstone Project | BML Munjal University (5th Semester)**  
> **Team:** Bhargavesh (Lead, Backend API, Data Security) • Neal Soni (Frontend) • Mayank Verma (System Design & Frontend) • Yash Yadav • Nitin Rao

---

## 📌 Project Overview
FillSync is a comprehensive, AI-assisted form automation platform and Chrome Extension designed to eliminate repetitive data entry across job applications, university admissions, government exam portals, and travel booking platforms.

---

## 📂 Repository Structure
- **`code/`** — All source code, scripts & extension packages:
  - **`fillsync/`** — Main application:
    - **`users/`** — User website (React + Vite, Tailwind CSS) & backend API (Node.js/Express, AES-256 encryption, Razorpay gateway)
    - **`extension/`** — Synced copy of Chromium Manifest V3 browser extension
    - **`superadmin/`** — Administrative management dashboard
    - **`shared-database/`** — Encrypted local storage and state management
  - **`fillsync-extension/`** & **`fillsync-extension.zip`** — Primary Chrome Manifest V3 extension & downloadable package
  - **`test-form.html`**, **`run.bat`**, **`generate_midsem_docs.cjs`**, **`extract_docs.ps1`**
- **Documentation & Reports (root):**
  - `Planning – Feature Identification(prj1).docx`
  - `PRJ-1 Project(Feasability study).docx`
  - `PRJ-1 Project(SRS).docx`
  - `PRJ - 1 Final Report.docx`
  - `PRJ-1 course handout.pdf`

---

## 🚀 Quick Start
Run from root:
```bash
.\code\run.bat
```
- **Backend:** `http://localhost:5000`
- **Frontend:** `http://localhost:5173`
