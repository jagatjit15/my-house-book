import React, { useState } from 'react';
import HouseholdLedger from './HouseholdLedger';

function App() {
  const [session, setSession] = useState({
    householdId: localStorage.getItem("ll_householdId"),
    memberId: localStorage.getItem("ll_memberId"),
  });

  const handleLogin = (householdId, memberId) => {
    localStorage.setItem("ll_householdId", householdId);
    localStorage.setItem("ll_memberId", memberId);
    setSession({ householdId, memberId });
    // Clear the ?invite= URL parameter without refreshing
    window.history.replaceState({}, document.title, "/");
  };

  const handleLogout = () => {
    localStorage.removeItem("ll_householdId");
    localStorage.removeItem("ll_memberId");
    setSession({ householdId: null, memberId: null });
  };

  return (
    <HouseholdLedger 
      householdId={session.householdId} 
      currentMemberId={session.memberId} 
      onLogin={handleLogin}
      onLogout={handleLogout} 
    />
  );
}

export default App;
