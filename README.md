# MyHouseBook (HisabKhata)

MyHouseBook is a modern, responsive web application designed for shared households to track expenses, manage budgets, and simplify settlements. Built with React and Firebase, it provides real-time updates and an intuitive interface for managing shared finances.

🌍 **Live Web App**: [https://myhousebook.web.app/](https://myhousebook.web.app/)

## 🌟 Key Features

*   **Real-time Collaboration**: Instant updates across all devices using Firebase Firestore.
*   **Expense Tracking**: Easily log, edit, and delete shared expenses.
*   **Smart Settlements**: Automatically calculates the most efficient way to settle debts between household members (minimizing the number of transactions).
*   **Rich Analytics**: 
    *   Monthly and Yearly velocity charts.
    *   Category-wise spending breakdown.
    *   Per-head share analysis.
*   **Interactive Calendar**: Visual representation of daily spending.
*   **Member Management**: Add household members and designate contribution status.
*   **Settlement Workflows**: Send, accept, or reject settlement requests natively in the app.

## 🚀 Tech Stack

*   **Frontend**: React, Vite
*   **Styling**: Custom CSS (Vanilla) with Lucide React for icons.
*   **Data Visualization**: Recharts
*   **Backend / Database**: Firebase Firestore
*   **Hosting**: Firebase Hosting (configured via `firebase.json`)

## 🛠️ Setup & Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com/jagatjit15/my-house-book.git
   cd my-house-book
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Firebase Configuration:**
   * Create a Firebase project.
   * Enable Firestore Database.
   * Add a web app to your Firebase project and copy the config.
   * Replace the placeholder config in `src/firebase.js` with your actual Firebase config.

4. **Run the development server:**
   ```bash
   npm run dev
   ```
   The app will typically be available at `http://localhost:5173`.

## 🛡️ Security & Authentication

The app features Firebase Authentication supporting Google Sign-In and Email & Password authentication. User authentication accounts link directly to household member profiles without altering the existing schema, ensuring zero data loss for existing transactions, debts, and settlements.

*   **Google Sign-In & Email/Password**: Secure identity management with password recovery.
*   **Safe Log Out**: Dedicated sign-out workflow that terminates active credentials without deleting member profiles or ledger records.
*   **Firestore Rules**: Validated schema and type safety across household subcollections and user profile storage.

## 📜 License
MIT License
