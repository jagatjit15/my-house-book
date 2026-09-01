# MyHouseBook Architecture (0-100)

This document provides a comprehensive overview of the architecture, data flow, and underlying features of the MyHouseBook application.

## 1. Application Overview

MyHouseBook is a client-heavy Single Page Application (SPA) built with React. It relies on Firebase Firestore as a real-time Backend-as-a-Service (BaaS). The core objective is to manage a shared ledger of expenses among household members, compute real-time splits, and orchestrate debt settlements.

## 2. Component Hierarchy

*   `App.jsx`: The root component. Handles local session management (`householdId`, `memberId` stored in `localStorage`).
*   `HouseholdLedger.jsx`: The main controller and view wrapper. It fetches data from Firestore via `onSnapshot` listeners and calculates all derived state (stats, history, calendar mapping).
    *   **Dashboard Tab**: Shows high-level stats, top spending categories, and recent transactions.
    *   **Expenses Tab (`ExpenseForm.jsx`)**: The UI to add or edit an expense.
    *   **Calendar Tab**: Maps expenses to a calendar grid for daily velocity analysis.
    *   **History Tab (`Charts.jsx` / Recharts)**: Displays velocity charts (monthly/yearly) and category/entity distribution.
    *   **Members Tab (`MembersTab.jsx`)**: Manage household members (add/remove/toggle contributor status).
    *   **Join Tab (`JoinTab.jsx`)**: Onboarding screen to create or join a household.
*   **Shared UI (`UI.jsx`, `ExpenseRow.jsx`)**: Reusable atomic components like buttons, inputs, empty states, and list rows.

## 3. Data Model (Firestore Schema)

The database uses a hierarchical sub-collection structure anchored by a `householdId`.

```
/households/{householdId}
  /members/{memberId}
    - id: string
    - name: string
    - color: string
    - isContributor: boolean
  
  /expenses/{expenseId}
    - id: string
    - amount: number
    - category: string
    - date: string (YYYY-MM-DD)
    - description: string
    - paidBy: string (memberId)
    - splitAmong: array<string> (memberIds)
    - addedBy: string (memberId)
  
  /settlementRequests/{reqId}
    - id: string
    - fromId: string (memberId paying)
    - toId: string (memberId receiving)
    - amount: number
    - method: string
    - status: string ('pending')
    - timestamp: number
```

## 4. Data Flow & Features (0-100)

### 0-20: Onboarding & Identity
1.  **Launch**: User opens the app. `App.jsx` checks `localStorage` for `ll_householdId` and `ll_memberId`.
2.  **Join/Create**: If no session exists, the `JoinTab` is shown. 
    *   User can create a new household (generates a unique `householdId`).
    *   User creates a member profile (generates `memberId`, assigns a random color).
3.  **Local Persistence**: The `householdId` and `memberId` are stored locally.

### 20-50: Expense Logging & Synchronization
4.  **Firestore Listeners**: `HouseholdLedger.jsx` establishes real-time `onSnapshot` listeners to the `members`, `expenses`, and `settlementRequests` collections for the active `householdId`.
5.  **Add Expense**: 
    *   User fills out `ExpenseForm.jsx`.
    *   Calculates `splitAmong` (either equally among all contributors or specific selected members).
    *   Writes to `/households/{id}/expenses/{expId}`.
6.  **Real-time Update**: The Firestore listener receives the new expense and updates the React state `expenses`, immediately triggering re-renders across all tabs.

### 50-80: Statistical Analysis & Optimization
7.  **`computeStats()` Algorithm**: 
    *   Iterates over all expenses in the current period.
    *   Aggregates total `paid` by each member.
    *   Distributes `share` based on the `splitAmong` array. (If non-contributors are included, their share is re-distributed among active contributors).
    *   Calculates a `balance` for each member (`paid - share`). A positive balance means the member is owed money; a negative balance means they owe money.
8.  **Velocity Charts**: Expenses are bucketed by month (for yearly view) or week (for monthly view) and mapped to Recharts.
9.  **React Optimization**: Computations are wrapped in `useMemo` hooks, keyed by `[expenses, members, historyAnchor]`, ensuring heavy math only runs when raw data or timeframes change.

### 80-100: Settlements & Debt Simplification
10. **`simplifyDebts()` Algorithm (Greedy approach)**:
    *   Separates members into `creditors` (balance > 0) and `debtors` (balance < 0).
    *   Sorts both lists by largest magnitude.
    *   Iteratively matches the largest debtor with the largest creditor, creating a settlement transaction, until all balances are zero. This guarantees the minimum number of transactions to clear all debts.
11. **Executing a Settlement**:
    *   User initiates a settlement on the History/Dashboard tab.
    *   App writes a document to `settlementRequests`.
    *   The receiving user sees a notification banner (via their real-time listener).
    *   If accepted, the app creates a special expense of category `settlement` (where `paidBy` = debtor, `splitAmong` = [creditor]). This offsets their balance in `computeStats()`.
    *   The `settlementRequest` document is deleted.

## 5. Security & Limitations

*   **Auth**: The app lacks standard JWT/Firebase Auth. Identity is purely claim-based via `localStorage`.
*   **Rules**: Firestore security relies entirely on schema validation (ensuring fields match expected primitive types). It prevents malformed data but cannot restrict read/write access to specific users, making the data accessible if the `householdId` is known.
