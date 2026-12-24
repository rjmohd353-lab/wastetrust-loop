
import { useEffect, useMemo, useState } from 'react'
import {
  collection,
  doc,
  onSnapshot,
  writeBatch,
  serverTimestamp,
  query,
  orderBy,
  limit,
  setDoc,
} from 'firebase/firestore'
import {
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  signInWithPopup,
  RecaptchaVerifier,
  signInWithPhoneNumber,
} from 'firebase/auth'
import { db, auth, googleProvider } from './firebase'
import './App.css'

const streams = [
  { name: 'Wet Waste', type: 'WET', icon: '🍃', color: 'green', desc: 'Food scraps and organic waste' },
  { name: 'Dry Waste', type: 'DRY', icon: '♻️', color: 'blue', desc: 'Paper, plastic and cardboard' },
  { name: 'Sanitary', type: 'SANITARY', icon: '🧴', color: 'orange', desc: 'Sealed sanitary waste' },
]

const roles = ['Household', 'Collector', 'Facility', 'Admin']

const roleDescriptions = {
  Household: 'Manage your waste pickups and track your collection records.',
  Collector: 'Accept collection requests and verify doorstep pickup evidence.',
  Facility: 'Receive verified waste and reconcile destination weights.',
  Admin: 'Monitor the complete waste lifecycle and review exceptions.',
}

const formatTime = () => new Date().toLocaleString()

function App() {
  const [user, setUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authMode, setAuthMode] = useState('login')
  const [authMethod, setAuthMethod] = useState('email')
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authPhone, setAuthPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [confirmation, setConfirmation] = useState(null)
  const [authBusy, setAuthBusy] = useState(false)

  const [requests, setRequests] = useState([])
  const [audit, setAudit] = useState([])
  const [loadingData, setLoadingData] = useState(true)
  const [connectionError, setConnectionError] = useState('')
  const [role, setRole] = useState('Household')
  const [notice, setNotice] = useState('')

  const [showForm, setShowForm] = useState(false)
  const [selectedStream, setSelectedStream] = useState('WET')
  const [address, setAddress] = useState('')
  const [zone, setZone] = useState('')
  const [notes, setNotes] = useState('')

  const [selectedRequestId, setSelectedRequestId] = useState(null)
  const [modalType, setModalType] = useState('')

  const [rfidRead, setRfidRead] = useState(false)
  const [rfidUid, setRfidUid] = useState('')
  const [lidChecked, setLidChecked] = useState(false)
  const [actualLidStream, setActualLidStream] = useState('DRY')
  const [weightChecked, setWeightChecked] = useState(false)
  const [weightIncrease, setWeightIncrease] = useState('250')

  const [destinationWeight, setDestinationWeight] = useState('')
  const [destinationNotes, setDestinationNotes] = useState('')

  const selectedRequest = requests.find(r => r.id === selectedRequestId)

  // Authentication listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async currentUser => {
      setUser(currentUser)
      setAuthLoading(false)

      if (currentUser) {
        try {
          await setDoc(
            doc(db, 'users', currentUser.uid),
            {
              uid: currentUser.uid,
              email: currentUser.email || '',
              phoneNumber: currentUser.phoneNumber || '',
              displayName: currentUser.displayName || '',
              lastLogin: serverTimestamp(),
            },
            { merge: true }
          )
        } catch (error) {
          console.error('User profile sync failed:', error)
        }
      }
    })

    return unsubscribe
  }, [])

  // Firestore real-time subscriptions
  useEffect(() => {
    if (!user) {
      setRequests([])
      setAudit([])
      setLoadingData(false)
      return
    }

    setLoadingData(true)
    setConnectionError('')

    const requestQuery = query(
      collection(db, 'pickupRequests'),
      orderBy('createdAt', 'desc')
    )

    const auditQuery = query(
      collection(db, 'auditLogs'),
      orderBy('createdAt', 'desc'),
      limit(100)
    )

    const unsubscribeRequests = onSnapshot(
      requestQuery,
      snapshot => {
        setRequests(snapshot.docs.map(item => ({
          id: item.id,
          ...item.data(),
        })))
        setLoadingData(false)
        setConnectionError('')
      },
      error => {
        console.error('Requests listener:', error)
        setConnectionError(error.message)
        setLoadingData(false)
      }
    )

    const unsubscribeAudit = onSnapshot(
      auditQuery,
      snapshot => {
        setAudit(snapshot.docs.map(item => ({
          id: item.id,
          ...item.data(),
        })))
      },
      error => console.error('Audit listener:', error)
    )

    return () => {
      unsubscribeRequests()
      unsubscribeAudit()
    }
  }, [user])

  const showNotice = message => {
    setNotice(message)
    window.setTimeout(() => setNotice(''), 3500)
  }

  const authenticate = async e => {
    e.preventDefault()
    setAuthBusy(true)

    try {
      if (authMethod === 'email') {
        if (authMode === 'signup') {
          await createUserWithEmailAndPassword(
            auth,
            authEmail.trim(),
            authPassword
          )
          showNotice('Account created successfully.')
        } else {
          await signInWithEmailAndPassword(
            auth,
            authEmail.trim(),
            authPassword
          )
          showNotice('Welcome back.')
        }
      }
    } catch (error) {
      showNotice(error.message)
    } finally {
      setAuthBusy(false)
    }
  }

  // Google login
  const googleLogin = async () => {
    setAuthBusy(true)

    try {
      await signInWithPopup(auth, googleProvider)
      showNotice('Google sign-in successful.')
    } catch (error) {
      showNotice(error.message)
    } finally {
      setAuthBusy(false)
    }
  }

  const sendPhoneOtp = async () => {
    if (!authPhone.trim()) {
      showNotice('Enter your phone number with country code.')
      return
    }

    setAuthBusy(true)

    try {
      if (!window.wasteTrustRecaptcha) {
        window.wasteTrustRecaptcha = new RecaptchaVerifier(
          auth,
          'recaptcha-container',
          { size: 'normal' }
        )
      }

      const result = await signInWithPhoneNumber(
        auth,
        authPhone.trim(),
        window.wasteTrustRecaptcha
      )

      setConfirmation(result)
      showNotice('OTP sent. Check your phone.')
    } catch (error) {
      showNotice(error.message)
      window.wasteTrustRecaptcha?.clear()
      window.wasteTrustRecaptcha = null
    } finally {
      setAuthBusy(false)
    }
  }

  const verifyPhoneOtp = async () => {
    if (!confirmation || !otp.trim()) return

    setAuthBusy(true)

    try {
      await confirmation.confirm(otp.trim())
      setConfirmation(null)
      setOtp('')
      showNotice('Phone verified successfully.')
    } catch (error) {
      showNotice('OTP verification failed. Check the code.')
    } finally {
      setAuthBusy(false)
    }
  }

  const logout = async () => {
    try {
      await signOut(auth)
      setRole('Household')
      showNotice('Signed out successfully.')
    } catch (error) {
      showNotice(error.message)
    }
  }

  const addAudit = (batch, requestId, action, detail) => {
    const auditRef = doc(collection(db, 'auditLogs'))

    batch.set(auditRef, {
      requestId,
      action,
      detail,
      role,
      actorUid: user.uid,
      actorEmail: user.email || '',
      time: formatTime(),
      createdAt: serverTimestamp(),
    })
  }

  const commitRequest = async (id, updates, action, detail) => {
    try {
      const batch = writeBatch(db)
      const requestRef = doc(db, 'pickupRequests', id)

      batch.update(requestRef, {
        ...updates,
        updatedAt: serverTimestamp(),
      })

      addAudit(batch, id, action, detail)
      await batch.commit()

      return true
    } catch (error) {
      console.error('Firestore update failed:', error)
      showNotice(`Save failed: ${error.message}`)
      return false
    }
  }

  const counts = useMemo(() => ({
    total: requests.length,
    requested: requests.filter(r => r.status === 'REQUESTED').length,
    assigned: requests.filter(r => r.status === 'ASSIGNED').length,
    verified: requests.filter(r => r.status === 'VERIFIED').length,
    received: requests.filter(r => r.status === 'RECEIVED').length,
    flagged: requests.filter(r =>
      ['FLAGGED', 'REVIEW', 'REJECTED'].includes(r.status)
    ).length,
  }), [requests])

  const householdRequests = requests.filter(
    r => r.createdBy === user?.uid
  )

  const collectorQueue = requests.filter(r =>
    ['REQUESTED', 'ASSIGNED', 'FLAGGED', 'REJECTED'].includes(r.status)
  )

  const facilityQueue = requests.filter(r =>
    ['VERIFIED', 'REVIEW'].includes(r.status)
  )

  const createRequest = async e => {
    e.preventDefault()

    if (!address.trim() || !zone.trim()) {
      showNotice('Please enter your address and area.')
      return
    }

    const nextNumber = Math.max(
      1000,
      ...requests.map(r => Number(String(r.id).replace('WT-', '')) || 0)
    ) + 1

    const id = `WT-${nextNumber}`

    const newRequest = {
      id,
      household: user.displayName || user.email || 'Registered Household',
      householdUid: user.uid,
      createdBy: user.uid,
      stream: selectedStream,
      weight: 'Awaiting pickup',
      weightGrams: 0,
      status: 'REQUESTED',
      time: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
      address: `${address.trim()}, ${zone.trim()}`,
      notes: notes.trim(),
      rewardEligible: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }

    try {
      const batch = writeBatch(db)

      batch.set(doc(db, 'pickupRequests', id), newRequest)

      addAudit(
        batch,
        id,
        'REQUEST CREATED',
        `Household requested ${selectedStream} pickup.`
      )

      await batch.commit()

      setShowForm(false)
      setAddress('')
      setZone('')
      setNotes('')
      showNotice('Pickup request saved to Firestore.')
    } catch (error) {
      showNotice(`Could not create request: ${error.message}`)
    }
  }

  const acceptRequest = async request => {
    const success = await commitRequest(
      request.id,
      {
        status: 'ASSIGNED',
        assignedAt: formatTime(),
        assignedCollector: user.uid,
      },
      'COLLECTOR ASSIGNED',
      'Pickup request accepted by collector.'
    )

    if (success) showNotice(`${request.id} assigned successfully.`)
  }

  const openCollectorVerification = request => {
    setSelectedRequestId(request.id)
    setModalType('collector')
    setRfidRead(false)
    setRfidUid(request.householdUid || '')
    setLidChecked(false)
    setActualLidStream(request.stream)
    setWeightChecked(false)
    setWeightIncrease('250')
  }

  const runVerification = async () => {
    if (!selectedRequest) return

    const grams = Number(weightIncrease)
    const hasWeight = weightChecked && Number.isFinite(grams) && grams >= 50

    const hasRfid =
      rfidRead &&
      Boolean(rfidUid.trim()) &&
      rfidUid.trim() === String(selectedRequest.householdUid || '').trim()

    const hasLid = lidChecked

    let newStatus = 'VERIFIED'
    let reason = 'All three pickup checks passed.'

    if (hasLid && actualLidStream !== selectedRequest.stream) {
      newStatus = 'FLAGGED'
      reason = `Stream mismatch: requested ${selectedRequest.stream}, detected ${actualLidStream}.`
    } else if (!hasRfid) {
      newStatus = 'REJECTED'
      reason = 'RFID identification evidence missing or does not match the registered household.'
    } else if (!hasLid) {
      newStatus = 'REJECTED'
      reason = 'Lid confirmation evidence missing.'
    } else if (!hasWeight) {
      newStatus = 'REJECTED'
      reason = 'Meaningful weight increase not detected.'
    }

    const updates = {
      status: newStatus,
      weight: newStatus === 'VERIFIED'
        ? `${(grams / 1000).toFixed(2)} kg`
        : selectedRequest.weight,
      weightGrams: newStatus === 'VERIFIED'
        ? grams
        : selectedRequest.weightGrams,
      verificationReason: reason,
      verifiedAt: formatTime(),
      proof: {
        rfid: hasRfid,
        rfidUid: rfidUid.trim(),
        lid: hasLid,
        detectedStream: actualLidStream,
        weight: hasWeight,
        weightGrams: hasWeight ? grams : 0,
      },
      rewardEligible: newStatus === 'VERIFIED',
    }

    const success = await commitRequest(
      selectedRequest.id,
      updates,
      `PICKUP ${newStatus}`,
      reason
    )

    if (!success) return

    setSelectedRequestId(null)
    setModalType('')

    showNotice(
      newStatus === 'VERIFIED'
        ? 'Pickup verified. Destination receiving is now enabled.'
        : newStatus === 'FLAGGED'
          ? 'Stream mismatch detected. Sent for review.'
          : 'Verification rejected. Reward not unlocked.'
    )
  }

  const openFacilityVerification = request => {
    setSelectedRequestId(request.id)
    setModalType('facility')
    setDestinationWeight(
      request.weightGrams ? String(request.weightGrams) : ''
    )
    setDestinationNotes('')
  }

  const reconcileDestination = async e => {
    e.preventDefault()
    if (!selectedRequest) return

    const receivedGrams = Number(destinationWeight)

    if (!Number.isFinite(receivedGrams) || receivedGrams <= 0) {
      showNotice('Enter a valid destination weight.')
      return
    }

    const sourceGrams = Number(selectedRequest.weightGrams || 0)
    const difference = Math.abs(receivedGrams - sourceGrams)
    const tolerance = Math.max(100, sourceGrams * 0.10)
    const matched = sourceGrams > 0 && difference <= tolerance

    const newStatus = matched ? 'RECEIVED' : 'REVIEW'

    const reason = matched
      ? 'Destination weight is within the demonstration tolerance.'
      : `Weight difference of ${difference}g exceeds the allowed demonstration tolerance.`

    const success = await commitRequest(
      selectedRequest.id,
      {
        status: newStatus,
        destinationWeightGrams: receivedGrams,
        destinationWeight: `${(receivedGrams / 1000).toFixed(2)} kg`,
        destinationDifferenceGrams: difference,
        destinationReason: reason,
        destinationNotes,
        receivedAt: formatTime(),
      },
      `DESTINATION ${newStatus}`,
      reason
    )

    if (!success) return

    setSelectedRequestId(null)
    setModalType('')

    showNotice(
      matched
        ? 'Waste received. Destination reconciliation passed.'
        : 'Weight mismatch. Record sent for manual review.'
    )
  }

  const resolveReview = async (request, decision) => {
    const status = decision === 'accept' ? 'RECEIVED' : 'FLAGGED'

    const detail = decision === 'accept'
      ? 'Admin/facility manually accepted the destination discrepancy.'
      : 'Destination discrepancy remains flagged for investigation.'

    const success = await commitRequest(
      request.id,
      {
        status,
        reviewDecision: decision,
        reviewReason: detail,
        rewardEligible: false,
      },
      `MANUAL REVIEW: ${status}`,
      detail
    )

    if (success) showNotice(`Review updated: ${status}.`)
  }

  const resetDemoData = () => {
    showNotice('Destructive database reset is disabled. Use Firebase Console for controlled cleanup.')
  }

  if (authLoading) {
    return (
      <div className="auth-loading">
        <div className="loader-ring" />
        <p>Connecting to WasteTrust Loop...</p>
      </div>
    )
  }

  if (!user) {
    return (
      <div className="auth-screen">
        <div className="auth-decoration auth-decoration-one" />
        <div className="auth-decoration auth-decoration-two" />

        <div className="auth-card">
          <div className="auth-brand">
            <div className="brand-icon">♻️</div>
            <div>
              <h2>WasteTrust</h2>
              <span>LOOP PLATFORM</span>
            </div>
          </div>

          <span className="eyebrow">DIGITAL WASTE LIFECYCLE</span>
          <h1>{authMode === 'signup' ? 'Create your account' : 'Welcome back'}</h1>
          <p className="auth-subtitle">
            Verify. Track. Reward. Build a cleaner community.
          </p>

          <div className="auth-methods">
            <button
              className={authMethod === 'email' ? 'auth-tab selected' : 'auth-tab'}
              onClick={() => setAuthMethod('email')}
            >
              Email
            </button>

            <button
              className={authMethod === 'phone' ? 'auth-tab selected' : 'auth-tab'}
              onClick={() => setAuthMethod('phone')}
            >
              Phone
            </button>
          </div>

          {authMethod === 'email' ? (
            <form onSubmit={authenticate} className="auth-form">
              <label>Email address</label>
              <input
                type="email"
                required
                value={authEmail}
                onChange={e => setAuthEmail(e.target.value)}
                placeholder="you@example.com"
              />

              <label>Password</label>
              <input
                type="password"
                minLength="6"
                required
                value={authPassword}
                onChange={e => setAuthPassword(e.target.value)}
                placeholder="Minimum 6 characters"
              />

              <button className="primary-btn full-btn" disabled={authBusy}>
                {authBusy
                  ? 'Please wait...'
                  : authMode === 'signup'
                    ? 'Create account'
                    : 'Sign in'}
              </button>
            </form>
          ) : (
            <div className="auth-form">
              <label>Phone number</label>
              <input
                type="tel"
                value={authPhone}
                onChange={e => setAuthPhone(e.target.value)}
                placeholder="+91XXXXXXXXXX"
              />

              {confirmation && (
                <>
                  <label>OTP verification code</label>
                  <input
                    value={otp}
                    onChange={e => setOtp(e.target.value)}
                    placeholder="Enter OTP"
                  />
                </>
              )}

              {!confirmation ? (
                <button
                  className="primary-btn full-btn"
                  onClick={sendPhoneOtp}
                  disabled={authBusy}
                >
                  Send OTP
                </button>
              ) : (
                <button
                  className="primary-btn full-btn"
                  onClick={verifyPhoneOtp}
                  disabled={authBusy}
                >
                  Verify OTP
                </button>
              )}

              <div id="recaptcha-container" />
            </div>
          )}

          <div className="auth-divider"><span>OR</span></div>

          <button
            className="google-btn"
            onClick={googleLogin}
            disabled={authBusy}
          >
            <strong>G</strong> Continue with Google
          </button>

          {authMethod === 'email' && (
            <p className="auth-switch">
              {authMode === 'signup'
                ? 'Already registered?'
                : 'New to WasteTrust?'}

              <button
                onClick={() => setAuthMode(
                  authMode === 'signup' ? 'login' : 'signup'
                )}
              >
                {authMode === 'signup' ? 'Sign in' : 'Create account'}
              </button>
            </p>
          )}

          <p className="auth-footnote">
            Secure authentication powered by Firebase.
          </p>
        </div>
      </div>
    )
  }

  const visibleRequests = role === 'Household'
    ? householdRequests
    : requests

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">♻️</div>
          <div>
            <h2>WasteTrust</h2>
            <span>LOOP PLATFORM</span>
          </div>
        </div>

        <div className="sidebar-label">WORKSPACE</div>

        <button className="nav-item active">
          <span>▦</span> Overview
        </button>

        <button
          className="nav-item"
          onClick={() => setShowForm(true)}
        >
          <span>＋</span> Pickup Requests
        </button>

        <button
          className="nav-item"
          onClick={() => showNotice('Live GPS tracking integration is planned for a later phase.')}
        >
          <span>⌖</span> Live Tracking
        </button>

        <button
          className="nav-item"
          onClick={() => showNotice('Rewards are currently eligible only after verified pickups.')}
        >
          <span>✧</span> Green Rewards
        </button>

        <button
          className="nav-item"
          onClick={() => showNotice('System reports are available in the Admin overview.')}
        >
          <span>▣</span> Reports
        </button>

        <div className="sidebar-bottom">
          <div className="profile-mini">
            <div className="profile-avatar">
              {(user.displayName || user.email || 'WT').slice(0, 2).toUpperCase()}
            </div>
            <div>
              <strong>{user.displayName || user.email}</strong>
              <span>Signed in</span>
            </div>
          </div>

          <button className="logout-btn" onClick={logout}>
            Sign out ↗
          </button>

          <span className="version-label">
            WASTETRUST LOOP · FIREBASE
          </span>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <div className="breadcrumb">Workspace / {role}</div>
            <h1>{role} Dashboard</h1>
          </div>

          <div className="topbar-right">
            <span className="simulation-tag">ROLE PREVIEW</span>

            <div className="role-panel">
              <label htmlFor="role-select">Preview role</label>
              <select
                id="role-select"
                value={role}
                onChange={e => {
                  setRole(e.target.value)
                  setSelectedRequestId(null)
                  setModalType('')
                }}
              >
                {roles.map(item => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </div>
          </div>
        </header>

        <div className="connection-status">
          <span className={`connection-dot ${connectionError ? 'offline' : ''}`} />

          {connectionError
            ? 'Firestore connection error'
            : loadingData
              ? 'Connecting to Firestore...'
              : 'Live Firestore sync active'}

          {connectionError && <span>{connectionError}</span>}
        </div>

        {loadingData ? (
          <div className="data-loading">
            <div className="loader-ring" />
            <p>Loading your workspace...</p>
          </div>
        ) : (
          <>
            <section className="welcome">
              <div>
                <span className="eyebrow">WASTETRUST LOOP</span>
                <h2>
                  {role === 'Collector'
                    ? 'Collection verification centre'
                    : `Welcome to your ${role.toLowerCase()} workspace`}
                </h2>
                <p>{roleDescriptions[role]}</p>
              </div>

              <div className="welcome-art">♻️</div>
            </section>

            {role === 'Household' && (
              <>
                <section className="household-banner">
                  <div>
                    <span className="eyebrow">YOUR GREEN JOURNEY</span>
                    <h2>Every verified pickup makes a difference.</h2>
                    <p>
                      Segregate correctly. Hand over responsibly. Build your Green Streak.
                    </p>
                    <button
                      className="primary-btn"
                      onClick={() => setShowForm(true)}
                    >
                      + Schedule a pickup
                    </button>
                  </div>

                  <BinIllustration />
                </section>

                <div className="stats-grid">
                  <StatCard
                    label="My Requests"
                    value={householdRequests.length}
                    icon="▣"
                  />

                  <StatCard
                    label="Verified Pickups"
                    value={householdRequests.filter(r =>
                      ['VERIFIED', 'RECEIVED'].includes(r.status)
                    ).length}
                    icon="✓"
                  />

                  <StatCard
                    label="Pending Requests"
                    value={householdRequests.filter(r =>
                      ['REQUESTED', 'ASSIGNED'].includes(r.status)
                    ).length}
                    icon="◷"
                  />

                  <StatCard
                    label="Reward Eligible"
                    value={householdRequests.filter(r =>
                      r.rewardEligible && r.status === 'VERIFIED'
                    ).length}
                    icon="✧"
                  />
                </div>

                <SectionHeading
                  title="Waste streams"
                  description="Choose the correct category before requesting collection."
                />

                <div className="streams-grid">
                  {streams.map(stream => (
                    <StreamCard key={stream.type} stream={stream} />
                  ))}
                </div>
              </>
            )}

            {role === 'Collector' && (
              <>
                <section className="collector-banner">
                  <div>
                    <span className="eyebrow">COLLECTOR WORKSPACE</span>
                    <h2>Verify the handover, not just the visit.</h2>
                    <p>
                      Every verified pickup needs household identification, correct stream and weight evidence.
                    </p>
                  </div>

                  <div className="collector-banner-icon">🚚</div>
                </section>

                <div className="stats-grid">
                  <StatCard label="Open Queue" value={collectorQueue.length} icon="▣" />
                  <StatCard label="Awaiting Pickup" value={counts.requested} icon="◷" />
                  <StatCard label="Verified Pickups" value={counts.verified} icon="✓" />
                  <StatCard label="Flagged Records" value={counts.flagged} icon="⚑" />
                </div>

                <InfoStrip title="Sensor simulation active">
                  RFID, lid and weight inputs are currently simulated in the browser. Actual Arduino data is not connected yet.
                </InfoStrip>

                <section className="panel">
                  <PanelHeading
                    title="Pickup assignment queue"
                    description="Accept a request, then run all three verification checks."
                    count={`${collectorQueue.length} items`}
                  />

                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Request</th>
                          <th>Household</th>
                          <th>Stream</th>
                          <th>Location</th>
                          <th>Status</th>
                          <th>Action</th>
                        </tr>
                      </thead>

                      <tbody>
                        {collectorQueue.map(request => (
                          <tr key={request.id}>
                            <td><strong>{request.id}</strong></td>
                            <td>{request.household}</td>
                            <td><span className="stream-code">{request.stream}</span></td>
                            <td>{request.address}</td>
                            <td><Status status={request.status} /></td>
                            <td>
                              {request.status === 'REQUESTED'
                                ? (
                                  <button
                                    className="action-btn"
                                    onClick={() => acceptRequest(request)}
                                  >
                                    Accept
                                  </button>
                                )
                                : (
                                  <button
                                    className="action-btn"
                                    onClick={() => openCollectorVerification(request)}
                                  >
                                    Verify pickup
                                  </button>
                                )}
                            </td>
                          </tr>
                        ))}

                        {!collectorQueue.length && (
                          <EmptyRow columns={6} text="No open pickup requests." />
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <ProcessSteps />
              </>
            )}

            {role === 'Facility' && (
              <>
                <section className="facility-banner">
                  <div>
                    <span className="eyebrow">FACILITY RECEIVING CENTRE</span>
                    <h2>Close the loop at the destination.</h2>
                    <p>
                      Compare the collector's verified weight with the received weight. Mismatches go to manual review.
                    </p>
                  </div>

                  <div className="facility-banner-icon">🏭</div>
                </section>

                <div className="stats-grid">
                  <StatCard label="Ready to Receive" value={counts.verified} icon="📦" />
                  <StatCard label="Successfully Received" value={counts.received} icon="✓" />
                  <StatCard
                    label="Manual Review"
                    value={requests.filter(r => r.status === 'REVIEW').length}
                    icon="⚑"
                  />
                  <StatCard
                    label="Flagged Records"
                    value={requests.filter(r => r.status === 'FLAGGED').length}
                    icon="!"
                  />
                </div>

                <InfoStrip title="Destination reconciliation">
                  Demo tolerance is the greater of 100 grams or 10% of the source weight. This is a provisional software rule, not a calibrated hardware standard.
                </InfoStrip>

                <section className="panel">
                  <PanelHeading
                    title="Facility receiving queue"
                    description="Only verified pickups can enter destination reconciliation."
                    count={`${facilityQueue.length} items`}
                  />

                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Request</th>
                          <th>Household</th>
                          <th>Stream</th>
                          <th>Source weight</th>
                          <th>Status</th>
                          <th>Action</th>
                        </tr>
                      </thead>

                      <tbody>
                        {facilityQueue.map(request => (
                          <tr key={request.id}>
                            <td><strong>{request.id}</strong></td>
                            <td>{request.household}</td>
                            <td><span className="stream-code">{request.stream}</span></td>
                            <td>{request.weight}</td>
                            <td><Status status={request.status} /></td>
                            <td>
                              {request.status === 'VERIFIED'
                                ? (
                                  <button
                                    className="action-btn"
                                    onClick={() => openFacilityVerification(request)}
                                  >
                                    Receive waste
                                  </button>
                                )
                                : <span className="muted-text">Review required</span>}
                            </td>
                          </tr>
                        ))}

                        {!facilityQueue.length && (
                          <EmptyRow columns={6} text="No verified pickups waiting for the facility." />
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="panel">
                  <PanelHeading
                    title="Destination records"
                    description="Completed and reviewed deliveries."
                  />

                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Request</th>
                          <th>Source</th>
                          <th>Received</th>
                          <th>Difference</th>
                          <th>Status</th>
                        </tr>
                      </thead>

                      <tbody>
                        {requests.filter(r =>
                          ['RECEIVED', 'REVIEW'].includes(r.status)
                        ).map(request => (
                          <tr key={request.id}>
                            <td><strong>{request.id}</strong></td>
                            <td>{request.weight}</td>
                            <td>{request.destinationWeight || 'Pending'}</td>
                            <td>
                              {request.destinationDifferenceGrams != null
                                ? `${request.destinationDifferenceGrams} g`
                                : 'N/A'}
                            </td>
                            <td><Status status={request.status} /></td>
                          </tr>
                        ))}

                        {!requests.some(r =>
                          ['RECEIVED', 'REVIEW'].includes(r.status)
                        ) && (
                          <EmptyRow columns={5} text="No destination records yet." />
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}

            {role === 'Admin' && (
              <>
                <section className="admin-banner">
                  <div>
                    <span className="eyebrow">SYSTEM CONTROL CENTRE</span>
                    <h2>One view of the complete waste lifecycle.</h2>
                    <p>
                      Monitor collection, proof validation, destination reconciliation and exceptions.
                    </p>
                  </div>

                  <div className="admin-banner-icon">📊</div>
                </section>

                <div className="stats-grid admin-stats">
                  <StatCard label="Total Requests" value={counts.total} icon="▣" />
                  <StatCard
                    label="Verified at Pickup"
                    value={counts.verified + counts.received}
                    icon="✓"
                  />
                  <StatCard label="Received at Facility" value={counts.received} icon="🏭" />
                  <StatCard
                    label="Exceptions"
                    value={counts.flagged + requests.filter(r => r.status === 'REVIEW').length}
                    icon="⚑"
                  />
                </div>

                <div className="admin-overview-grid">
                  <section className="panel">
                    <PanelHeading
                      title="Lifecycle distribution"
                      description="Current request status across the platform."
                    />

                    <div className="lifecycle-list">
                      {[
                        ['Requested', counts.requested, '#d9a23c'],
                        ['Assigned', counts.assigned, '#6795cb'],
                        ['Verified', counts.verified, '#59a66b'],
                        ['Received', counts.received, '#378b68'],
                        ['Exceptions', counts.flagged, '#cf7767'],
                      ].map(([label, value, color]) => (
                        <div className="lifecycle-row" key={label}>
                          <div>
                            <span>{label}</span>
                            <strong>{value}</strong>
                          </div>
                          <div className="lifecycle-track">
                            <div
                              style={{
                                width: `${counts.total ? value / counts.total * 100 : 0}%`,
                                background: color,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="panel">
                    <PanelHeading
                      title="Stream breakdown"
                      description="Requests by waste category."
                    />

                    <div className="stream-breakdown">
                      {streams.map(stream => (
                        <div className="stream-breakdown-row" key={stream.type}>
                          <span>{stream.icon} {stream.name}</span>
                          <strong>
                            {requests.filter(r => r.stream === stream.type).length}
                          </strong>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>

                <section className="panel">
                  <PanelHeading
                    title="Exception management"
                    description="Review mismatches before considering any reward or final acceptance."
                  />

                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Request</th>
                          <th>Household</th>
                          <th>Status</th>
                          <th>Reason</th>
                          <th>Action</th>
                        </tr>
                      </thead>

                      <tbody>
                        {requests.filter(r =>
                          ['FLAGGED', 'REVIEW', 'REJECTED'].includes(r.status)
                        ).map(request => (
                          <tr key={request.id}>
                            <td><strong>{request.id}</strong></td>
                            <td>{request.household}</td>
                            <td><Status status={request.status} /></td>
                            <td>
                              {request.destinationReason ||
                                request.verificationReason ||
                                'Manual review required'}
                            </td>
                            <td>
                              {request.status === 'REVIEW' ? (
                                <div className="inline-actions">
                                  <button
                                    className="action-btn"
                                    onClick={() => resolveReview(request, 'accept')}
                                  >
                                    Accept
                                  </button>

                                  <button
                                    className="action-btn danger-btn"
                                    onClick={() => resolveReview(request, 'reject')}
                                  >
                                    Flag
                                  </button>
                                </div>
                              ) : (
                                <span className="muted-text">
                                  Investigation required
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}

                        {!requests.some(r =>
                          ['FLAGGED', 'REVIEW', 'REJECTED'].includes(r.status)
                        ) && (
                          <EmptyRow columns={5} text="No exceptions currently recorded." />
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="panel">
                  <PanelHeading
                    title="Activity audit log"
                    description="Recent actions recorded in Firestore."
                    count={`${audit.length} events`}
                  />

                  <div className="audit-list">
                    {audit.slice(0, 12).map(item => (
                      <div className="audit-item" key={item.id}>
                        <div className="audit-dot" />
                        <div>
                          <strong>{item.action} · {item.requestId}</strong>
                          <p>{item.detail}</p>
                          <span>{item.role} · {item.time}</span>
                        </div>
                      </div>
                    ))}

                    {!audit.length && (
                      <p className="module-placeholder">No activity recorded yet.</p>
                    )}
                  </div>
                </section>

                <section className="panel admin-tools">
                  <div>
                    <h3>Database management</h3>
                    <p>
                      Records are stored in Firestore. Destructive reset is intentionally disabled in this preview dashboard.
                    </p>
                  </div>

                  <button
                    className="action-btn danger-btn"
                    onClick={resetDemoData}
                  >
                    Database status
                  </button>
                </section>
              </>
            )}

            <section className="panel activity-panel">
              <PanelHeading
                title={role === 'Household' ? 'My pickup activity' : 'Recent pickup activity'}
                description="Live records from Firestore."
              />

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Request ID</th>
                      <th>Household</th>
                      <th>Stream</th>
                      <th>Weight</th>
                      <th>Status</th>
                      <th>Time</th>
                    </tr>
                  </thead>

                  <tbody>
                    {visibleRequests.slice(0, 20).map(request => (
                      <tr key={request.id}>
                        <td><strong>{request.id}</strong></td>
                        <td>{request.household}</td>
                        <td>{request.stream}</td>
                        <td>{request.weight}</td>
                        <td><Status status={request.status} /></td>
                        <td>{request.time}</td>
                      </tr>
                    ))}

                    {!visibleRequests.length && (
                      <EmptyRow columns={6} text="No pickup activity yet." />
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        <footer className="app-footer">
          WasteTrust Loop · Verify → Track → Reward
        </footer>
      </main>

      {showForm && (
        <div
          className="modal-backdrop"
          onClick={() => setShowForm(false)}
        >
          <form
            className="request-modal"
            onSubmit={createRequest}
            onClick={e => e.stopPropagation()}
          >
            <ModalHeader
              eyebrow="NEW COLLECTION"
              title="Schedule a pickup"
              onClose={() => setShowForm(false)}
            />

            <label>Waste category</label>
            <select
              value={selectedStream}
              onChange={e => setSelectedStream(e.target.value)}
            >
              {streams.map(s => (
                <option key={s.type} value={s.type}>{s.name}</option>
              ))}
            </select>

            <label>Pickup address</label>
            <input
              required
              value={address}
              onChange={e => setAddress(e.target.value)}
              placeholder="Enter house / street address"
            />

            <label>Area / Zone</label>
            <input
              required
              value={zone}
              onChange={e => setZone(e.target.value)}
              placeholder="Enter your area or zone"
            />

            <label>Additional instructions (optional)</label>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Instructions for the collector..."
              rows="3"
            />

            <button type="submit" className="primary-btn full-btn">
              Submit pickup request
            </button>
          </form>
        </div>
      )}

      {selectedRequest && modalType === 'collector' && (
        <div
          className="modal-backdrop"
          onClick={() => setModalType('')}
        >
          <section
            className="request-modal verification-modal"
            onClick={e => e.stopPropagation()}
          >
            <ModalHeader
              eyebrow="COLLECTOR · PROOF CHECK"
              title={`Verify ${selectedRequest.id}`}
              subtitle={`${selectedRequest.household} · ${selectedRequest.stream}`}
              onClose={() => setModalType('')}
            />

            <div className="verification-demo-label">
              <span className="simulation-dot" /> SIMULATED SENSOR INPUT
            </div>

            <VerificationCheck
              title="1. Household RFID identification"
              description="Confirm the registered household card."
            >
              <input
                type="checkbox"
                checked={rfidRead}
                onChange={e => setRfidRead(e.target.checked)}
              />
              <label>RFID UID</label>
              <input
                value={rfidUid}
                onChange={e => setRfidUid(e.target.value)}
                placeholder="Enter RFID UID"
              />
            </VerificationCheck>

            <VerificationCheck
              title="2. Correct lid confirmation"
              description="Confirm which waste stream lid was opened."
            >
              <input
                type="checkbox"
                checked={lidChecked}
                onChange={e => setLidChecked(e.target.checked)}
              />
              <label>Detected lid stream</label>
              <select
                value={actualLidStream}
                onChange={e => setActualLidStream(e.target.value)}
              >
                {streams.map(s => (
                  <option key={s.type} value={s.type}>{s.name}</option>
                ))}
              </select>
              <p className="expected-stream">
                Expected stream: <strong>{selectedRequest.stream}</strong>
              </p>
            </VerificationCheck>

            <VerificationCheck
              title="3. Weight evidence"
              description="Confirm a meaningful increase in measured weight."
            >
              <input
                type="checkbox"
                checked={weightChecked}
                onChange={e => setWeightChecked(e.target.checked)}
              />
              <label>Weight increase (grams)</label>
              <input
                type="number"
                min="0"
                value={weightIncrease}
                onChange={e => setWeightIncrease(e.target.value)}
              />
              <p className="expected-stream">
                Demo threshold: at least 50 grams. Actual threshold requires calibration.
              </p>
            </VerificationCheck>

            <div className="verification-warning">
              RFID identifies the household. It does not independently prove correct segregation or handover.
            </div>

            <button
              className="primary-btn full-btn"
              onClick={runVerification}
            >
              Run pickup verification
            </button>
          </section>
        </div>
      )}

      {selectedRequest && modalType === 'facility' && (
        <div
          className="modal-backdrop"
          onClick={() => setModalType('')}
        >
          <form
            className="request-modal verification-modal"
            onSubmit={reconcileDestination}
            onClick={e => e.stopPropagation()}
          >
            <ModalHeader
              eyebrow="FACILITY · DESTINATION CHECK"
              title={`Receive ${selectedRequest.id}`}
              subtitle={`${selectedRequest.household} · ${selectedRequest.stream}`}
              onClose={() => setModalType('')}
            />

            <div className="destination-summary">
              <div>
                <span>Collector source weight</span>
                <strong>{selectedRequest.weight}</strong>
              </div>
              <div>
                <span>Waste stream</span>
                <strong>{selectedRequest.stream}</strong>
              </div>
            </div>

            <label>Destination received weight (grams)</label>
            <input
              type="number"
              min="1"
              required
              value={destinationWeight}
              onChange={e => setDestinationWeight(e.target.value)}
              placeholder="Enter measured weight in grams"
            />

            <label>Receiving notes (optional)</label>
            <textarea
              rows="3"
              value={destinationNotes}
              onChange={e => setDestinationNotes(e.target.value)}
              placeholder="Condition, packaging or discrepancy notes..."
            />

            <div className="verification-warning">
              The software compares source and destination weight using the provisional demo tolerance. A mismatch goes to REVIEW and is not automatically rewarded.
            </div>

            <button type="submit" className="primary-btn full-btn">
              Reconcile and record receiving
            </button>
          </form>
        </div>
      )}

      {notice && <div className="toast">{notice}</div>}
    </div>
  )
}

function BinIllustration() {
  const [activeBin, setActiveBin] = useState('WET')

  const binData = [
    {
      type: 'WET',
      name: 'Wet Waste',
      icon: '🍃',
      className: 'wt3d-green',
      description: 'Food scraps, vegetable peels, fruit waste and other biodegradable material.',
      examples: 'Food scraps · Fruit peels · Garden waste',
      action: 'Keep organic waste separate for responsible processing.',
    },
    {
      type: 'DRY',
      name: 'Dry Waste',
      icon: '♻️',
      className: 'wt3d-blue',
      description: 'Clean and dry recyclable materials that can enter the recycling chain.',
      examples: 'Paper · Plastic · Cardboard',
      action: 'Keep recyclables clean and dry before collection.',
    },
    {
      type: 'SANITARY',
      name: 'Sanitary Waste',
      icon: '🧴',
      className: 'wt3d-orange',
      description: 'Sanitary waste that needs safe packaging and separate handling.',
      examples: 'Sanitary pads · Diapers · Hygiene waste',
      action: 'Wrap securely and follow local disposal guidelines.',
    },
  ]

  const selected = binData.find(bin => bin.type === activeBin)

  return (
    <div className="wt3d-scene">
      <div className="wt3d-heading">
        <span className="wt3d-live-dot" />
        THREE-STREAM SEGREGATION
      </div>

      <div className="wt3d-platform">
        <div className="wt3d-bins">
          {binData.map(bin => (
            <button
              type="button"
              key={bin.type}
              className={`wt3d-bin ${bin.className} ${
                activeBin === bin.type ? 'wt3d-selected' : ''
              }`}
              onClick={() => setActiveBin(bin.type)}
              aria-pressed={activeBin === bin.type}
              aria-label={`Select ${bin.name}`}
            >
              <span className="wt3d-lid">
                <span />
              </span>

              <span className="wt3d-body">
                <span className="wt3d-bin-icon">{bin.icon}</span>
                <strong>{bin.type}</strong>
              </span>

              <span className="wt3d-bin-label">{bin.name}</span>
              <span className="wt3d-indicator" />
            </button>
          ))}
        </div>
      </div>

      <div className="wt3d-info">
        <div className="wt3d-info-icon">{selected.icon}</div>
        <div className="wt3d-info-content">
          <span>SELECTED WASTE STREAM</span>
          <strong>{selected.name}</strong>
          <p>{selected.description}</p>
          <small>{selected.examples}</small>
        </div>
      </div>

      <div className="wt3d-guidance">
        <span>♻</span>
        {selected.action}
      </div>

      <p className="wt3d-caption">
        Interactive visual guide · Select a bin to explore
      </p>
    </div>
  )
}

function StatCard({ label, value, icon }) {
  return (
    <div className="stat-card">
      <div className="stat-card-icon">{icon}</div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </div>
  )
}

function Status({ status }) {
  return (
    <span className={`status status-${String(status).toLowerCase().replaceAll(' ', '-')}`}>
      {status}
    </span>
  )
}

function SectionHeading({ title, description }) {
  return (
    <section className="section-heading">
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </section>
  )
}

function PanelHeading({ title, description, count }) {
  return (
    <div className="panel-heading">
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      {count && <span className="queue-count">{count}</span>}
    </div>
  )
}

function EmptyRow({ columns, text }) {
  return (
    <tr>
      <td colSpan={columns} className="empty-row">{text}</td>
    </tr>
  )
}

function StreamCard({ stream }) {
  return (
    <div className="stream-card">
      <div className={`stream-icon ${stream.color}`}>{stream.icon}</div>
      <h3>{stream.name}</h3>
      <p>{stream.desc}</p>
      <span className="stream-code">{stream.type}</span>
    </div>
  )
}

function InfoStrip({ title, children }) {
  return (
    <section className="collector-info-strip">
      <div className="collector-info-icon">ⓘ</div>
      <div>
        <strong>{title}</strong>
        <p>{children}</p>
      </div>
    </section>
  )
}

function ProcessSteps() {
  return (
    <section className="collector-steps">
      {[
        ['01', 'Identify', 'Read the household RFID card.'],
        ['02', 'Check stream', 'Confirm the correct bin lid.'],
        ['03', 'Measure', 'Confirm a meaningful weight increase.'],
        ['04', 'Verify', 'Unlock destination receiving after proof passes.'],
      ].map(([number, title, description]) => (
        <div className="collector-step" key={number}>
          <span>{number}</span>
          <strong>{title}</strong>
          <p>{description}</p>
        </div>
      ))}
    </section>
  )
}

function ModalHeader({ eyebrow, title, subtitle, onClose }) {
  return (
    <div className="modal-heading">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>

      <button
        type="button"
        className="close-btn"
        onClick={onClose}
      >
        ×
      </button>
    </div>
  )
}

function VerificationCheck({ title, description, children }) {
  const items = Array.isArray(children) ? children : [children]

  return (
    <div className="verification-check">
      <div className="verification-check-head">
        <div>
          <strong>{title}</strong>
          <p>{description}</p>
        </div>
        {items[0]}
      </div>

      {items.slice(1)}
    </div>
  )
}

export default App
