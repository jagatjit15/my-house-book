# MyHouseBook (HisabKhata)

MyHouseBook is a modern, responsive web application designed for shared households to track expenses, manage budgets, and simplify settlements. Built with React and Firebase, it provides real-time updates and an intuitive interface for managing shared finances.

🌍 **Live Web App**: [https://myhousebook.web.app/](https://myhousebook.web.app/)

## 🌟 Key Features

*   **Real-time Collaboration**: Instant updates across all devices using Firebase Firestore.
*   **Expense Tracking**: Easily log, edit, and delete shared expenses.
*   **Smart Settlements**: Suggests transfers between household members using a greedy matching algorithm.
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
   # Use Node 24.12 or newer for the updated Firebase packages.
   npm ci
   ```

3. **Use a local test project.** The default configuration points to production. Start the Firebase emulators with a dedicated demo project, then use emulator mode in a second terminal.

   ```powershell
   firebase emulators:start --only "auth,firestore" --project demo-hk
   ```

   ```powershell
   npm.cmd run dev -- --mode emulator --host 127.0.0.1
   ```

4. **Check readiness.** Follow [the readiness report](PRODUCTION_READINESS.md) before release. The test suite reloads rules in the local demo-hk emulator.

## Privacy and architecture

See [architecture.md](architecture.md) for authentication, household access, private statement handling and data storage. Read the [privacy assessment](PRIVACY_ASSESSMENT.md) before changing linkage, retention, encryption or account deletion. [AGENTS.md](AGENTS.md) records project decisions and development conventions.

## License
MIT License
