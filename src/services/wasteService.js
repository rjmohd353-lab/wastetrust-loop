
import {
  collection,
  addDoc,
  doc,
  updateDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  serverTimestamp,
} from 'firebase/firestore'

import { db } from '../firebase'

// Create a pickup request
export async function createPickupRequest(data, userId) {
  if (!userId) {
    throw new Error('User authentication is required.')
  }

  const allowedStreams = ['WET', 'DRY', 'SANITARY']

  if (!allowedStreams.includes(data.stream)) {
    throw new Error('Invalid waste stream.')
  }

  if (!data.address?.trim() || !data.zone?.trim()) {
    throw new Error('Address and zone are required.')
  }

  const request = {
    householdId: userId,
    stream: data.stream,
    address: data.address.trim(),
    zone: data.zone.trim(),
    notes: data.notes?.trim() || '',
    status: 'REQUESTED',
    weight: null,
    verification: {
      rfid: false,
      lid: false,
      weight: false,
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }

  const result = await addDoc(
    collection(db, 'pickupRequests'),
    request
  )

  return result.id
}

// Listen to a household's pickup requests
export function subscribeToHouseholdRequests(userId, callback, onError) {
  if (!userId) {
    throw new Error('User authentication is required.')
  }

  const requestsQuery = query(
    collection(db, 'pickupRequests'),
    where('householdId', '==', userId),
    orderBy('createdAt', 'desc')
  )

  return onSnapshot(
    requestsQuery,
    snapshot => {
      const requests = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data(),
      }))

      callback(requests)
    },
    error => onError?.(error)
  )
}

// Update request status
export async function updatePickupStatus(requestId, status) {
  const allowedStatuses = [
    'REQUESTED',
    'ASSIGNED',
    'IN TRANSIT',
    'VERIFIED',
    'REJECTED',
    'FLAGGED',
  ]

  if (!allowedStatuses.includes(status)) {
    throw new Error('Invalid pickup status.')
  }

  if (status === 'VERIFIED') {
    throw new Error(
      'Verification must come from validated hardware evidence.'
    )
  }

  await updateDoc(
    doc(db, 'pickupRequests', requestId),
    {
      status,
      updatedAt: serverTimestamp(),
    }
  )
}
