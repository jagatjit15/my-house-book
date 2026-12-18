import React, { useState, useEffect } from 'react';
import HouseholdLedger from './HouseholdLedger';
import { db, auth, onAuthStateChanged, signOut } from './firebase';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { secureStorage, encryptText } from './crypto';

function App() {
  // Always initialize session synchronously from localStorage so the user is never logged out on refresh
  const [session, setSession] = useState(() => ({
    householdId: localStorage.getItem("ll_householdId") || null,
    memberId: localStorage.getItem("ll_memberId") || null,
  }));
  const [authUser, setAuthUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);

      if (user) {
        // User is logged into Firebase Auth
        let activeHId = localStorage.getItem("ll_householdId");
        let activeMId = localStorage.getItem("ll_memberId");

        // If local storage doesn't have an active session, look up linked account
        if (!activeHId || !activeMId) {
          // 1. Try local cached mapping for this user
          try {
            const localAcc = secureStorage.getItem("ll_account_" + user.uid) ||
                             (user.email && secureStorage.getItem("ll_account_" + user.email.toLowerCase())) ||
                             secureStorage.getItem("ll_last_linked_account");
            if (localAcc) {
              const parsed = JSON.parse(localAcc);
              if (parsed.householdId && parsed.memberId) {
                activeHId = parsed.householdId;
                activeMId = parsed.memberId;
              }
            }
          } catch (e) {
            console.warn("Local storage check error:", e);
          }

          // 2. Try Firestore /users/{user.uid}
          if (!activeHId || !activeMId) {
            try {
              const userDocRef = doc(db, "users", user.uid);
              const userSnap = await getDoc(userDocRef);
              if (userSnap.exists()) {
                const uData = userSnap.data();
                if (uData.householdId && uData.memberId) {
                  activeHId = uData.householdId;
                  activeMId = uData.memberId;
                }
              }
            } catch (rulesErr) {
              console.warn("Firestore /users lookup note:", rulesErr.message);
            }
          }
        }

        // If we have an active household & member, lock and sync
        if (activeHId && activeMId) {
          localStorage.setItem("ll_householdId", activeHId);
          localStorage.setItem("ll_memberId", activeMId);
          secureStorage.setItem("ll_account_" + user.uid, JSON.stringify({ householdId: activeHId, memberId: activeMId, email: user.email }));
          if (user.email) {
            secureStorage.setItem("ll_account_" + user.email.toLowerCase(), JSON.stringify({ householdId: activeHId, memberId: activeMId, email: user.email }));
          }
          secureStorage.setItem("ll_last_linked_account", JSON.stringify({ uid: user.uid, email: user.email, householdId: activeHId, memberId: activeMId }));
          
          // Remove from unauthenticated local guest profiles because this account is now secured by email!
          try {
            const profiles = JSON.parse(localStorage.getItem("ll_profiles") || "{}");
            delete profiles[`${activeHId}-${activeMId}`];
            localStorage.setItem("ll_profiles", JSON.stringify(profiles));
          } catch (e) {
            console.warn("Profile cleanup note:", e);
          }

          setSession({ householdId: activeHId, memberId: activeMId });

          // Background sync to Firestore without blocking or resetting session
          try {
            setDoc(doc(db, "users", user.uid), {
              uid: user.uid,
              email: user.email || "",
              displayName: user.displayName || "",
              householdId: activeHId,
              memberId: activeMId,
              updatedAt: Date.now()
            }, { merge: true }).catch(() => {});

            const encEmail = user.email ? await encryptText(user.email, activeHId) : "";
            updateDoc(doc(db, "households", activeHId, "members", activeMId), {
              authUid: user.uid,
              email: encEmail
            }).catch(() => {});
          } catch (syncErr) {
            console.warn("Background sync note:", syncErr);
          }
        }
      } else {
        // User not logged into Firebase Auth. Keep whatever is in localStorage!
        const localHId = localStorage.getItem("ll_householdId");
        const localMId = localStorage.getItem("ll_memberId");
        if (localHId && localMId) {
          setSession({ householdId: localHId, memberId: localMId });
        } else {
          setSession({ householdId: null, memberId: null });
        }
      }

      setAuthLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const handleLogin = async (householdId, memberId) => {
    localStorage.setItem("ll_householdId", householdId);
    localStorage.setItem("ll_memberId", memberId);
    setSession({ householdId, memberId });

    const user = auth.currentUser || authUser;
    if (user) {
      secureStorage.setItem("ll_account_" + user.uid, JSON.stringify({ householdId, memberId, email: user.email }));
      if (user.email) {
        secureStorage.setItem("ll_account_" + user.email.toLowerCase(), JSON.stringify({ householdId, memberId, email: user.email }));
      }
      secureStorage.setItem("ll_last_linked_account", JSON.stringify({ uid: user.uid, email: user.email, householdId, memberId }));

      // Remove from unauthenticated local guest profiles
      try {
        const profiles = JSON.parse(localStorage.getItem("ll_profiles") || "{}");
        delete profiles[`${householdId}-${memberId}`];
        localStorage.setItem("ll_profiles", JSON.stringify(profiles));
      } catch (e) {
        console.warn("Profile cleanup note:", e);
      }

      // Update member record in Firestore
      try {
        const encEmail = user.email ? await encryptText(user.email, householdId) : "";
        await updateDoc(doc(db, "households", householdId, "members", memberId), {
          authUid: user.uid,
          email: encEmail
        });
      } catch (err) {
        console.warn("Could not update member record in Firestore:", err);
      }

      // Update /users/{uid} in Firestore
      try {
        await setDoc(doc(db, "users", user.uid), {
          uid: user.uid,
          email: user.email || "",
          displayName: user.displayName || "",
          householdId,
          memberId,
          updatedAt: Date.now()
        }, { merge: true });
      } catch (err) {
        console.warn("Firestore /users note:", err.message);
      }
    }

    // Clear the ?invite= URL parameter without refreshing
    window.history.replaceState({}, document.title, "/");
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch (err) {
      console.error("Sign out error:", err);
    }
    localStorage.removeItem("ll_householdId");
    localStorage.removeItem("ll_memberId");
    setSession({ householdId: null, memberId: null });
    setAuthUser(null);
  };

  const handleLinkAccount = async (user) => {
    setAuthUser(user);
    if (!user) return;
    const hId = session.householdId || localStorage.getItem("ll_householdId");
    const mId = session.memberId || localStorage.getItem("ll_memberId");
    if (hId && mId) {
      localStorage.setItem("ll_householdId", hId);
      localStorage.setItem("ll_memberId", mId);
      secureStorage.setItem("ll_account_" + user.uid, JSON.stringify({ householdId: hId, memberId: mId, email: user.email }));
      if (user.email) {
        secureStorage.setItem("ll_account_" + user.email.toLowerCase(), JSON.stringify({ householdId: hId, memberId: mId, email: user.email }));
      }
      secureStorage.setItem("ll_last_linked_account", JSON.stringify({ uid: user.uid, email: user.email, householdId: hId, memberId: mId }));
      
      // Remove from unauthenticated local guest profiles
      try {
        const profiles = JSON.parse(localStorage.getItem("ll_profiles") || "{}");
        delete profiles[`${hId}-${mId}`];
        localStorage.setItem("ll_profiles", JSON.stringify(profiles));
      } catch (e) {
        console.warn("Profile cleanup note:", e);
      }

      setSession({ householdId: hId, memberId: mId });

      try {
        const encEmail = user.email ? await encryptText(user.email, hId) : "";
        await updateDoc(doc(db, "households", hId, "members", mId), {
          authUid: user.uid,
          email: encEmail
        });
      } catch (err) {
        console.warn("Could not link member doc:", err);
      }

      try {
        await setDoc(doc(db, "users", user.uid), {
          uid: user.uid,
          email: user.email || "",
          displayName: user.displayName || "",
          householdId: hId,
          memberId: mId,
          updatedAt: Date.now()
        }, { merge: true });
      } catch (err) {
        console.warn("Firestore /users note:", err.message);
      }
    }
  };

  return (
    <HouseholdLedger 
      householdId={session.householdId} 
      currentMemberId={session.memberId} 
      authUser={authUser}
      authLoading={authLoading}
      onLogin={handleLogin}
      onLogout={handleLogout}
      onLinkAccount={handleLinkAccount}
    />
  );
}

export default App;
