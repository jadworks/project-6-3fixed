import { initializeApp } from 'firebase/app'
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Unsubscribe,
  type User,
} from 'firebase/auth'
import { doc, getDocFromServer, getFirestore, initializeFirestore, type Firestore } from 'firebase/firestore'
import firebaseConfig from '../../firebase-applet-config.json'

const app = initializeApp(firebaseConfig)

function createFirestoreDb(): Firestore {
  if (typeof window !== 'undefined') {
    try {
      return initializeFirestore(
        app,
        { experimentalForceLongPolling: true },
        firebaseConfig.firestoreDatabaseId,
      )
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId)
    }
  }
  return getFirestore(app, firebaseConfig.firestoreDatabaseId)
}

export const db = createFirestoreDb()
export const auth = getAuth(app)

const googleProvider = new GoogleAuthProvider()
googleProvider.setCustomParameters({ prompt: 'select_account' })

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string
  operationType: OperationType
  path: string | null
  authInfo: {
    userId?: string | null
    email?: string | null
    emailVerified?: boolean | null
    isAnonymous?: boolean | null
    tenantId?: string | null
    providerInfo?: {
      providerId?: string | null
      email?: string | null
    }[]
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map(provider => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo))
  throw new Error(JSON.stringify(errInfo))
}

let connectionChecked = false
export async function testConnection(): Promise<boolean> {
  if (connectionChecked) return true
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false
  }
  connectionChecked = true
  try {
    await getDocFromServer(doc(db, 'test', 'connection'))
    return true
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore backend unreachable during boot check; running with local save fallback.')
    }
    return false
  }
}

export async function signInWithGoogle(): Promise<User | null> {
  const credential = await signInWithPopup(auth, googleProvider)
  return credential.user
}

export async function signOutPlayer(): Promise<void> {
  await signOut(auth)
}

export function subscribeAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback)
}
