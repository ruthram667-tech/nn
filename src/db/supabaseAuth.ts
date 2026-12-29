import type { AuthUser, UserRole } from '../domain/types';
import { getSupabaseClient, isCloudSyncConfigured } from './supabaseClient';

export const CLOUD_SESSION_CACHE_KEY = 'tn_news_agency_cloud_session_v1';
export const PENDING_SIGNUP_META_KEY = 'tn_news_agency_pending_signup_v1';

/** Minimal offline-safe cached session metadata (never stores passwords or tokens). */
export interface CachedCloudSession {
  userId: string;
  email: string;
  agentName: string;
  agencyId: string;
  agencyName: string;
  role: UserRole;
  lastVerifiedAt: string;
}

export interface PendingOwnerSignupMeta {
  email: string;
  agencyName: string;
  ownerName: string;
  phone: string;
  address: string;
}

export type CloudAuthResult =
  | { ok: true; session: CachedCloudSession }
  | {
      ok: false;
      error: string;
      needsEmailConfirmation?: boolean;
      needsAgencySetup?: boolean;
    };

export function readCachedCloudSession(storage?: Storage): CachedCloudSession | null {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return null;
    const raw = store.getItem(CLOUD_SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedCloudSession>;
    if (
      !parsed ||
      typeof parsed.userId !== 'string' ||
      typeof parsed.agencyId !== 'string' ||
      (parsed.role !== 'owner' && parsed.role !== 'staff')
    ) {
      return null;
    }
    return {
      userId: parsed.userId,
      email: typeof parsed.email === 'string' ? parsed.email : '',
      agentName: typeof parsed.agentName === 'string' ? parsed.agentName : 'Agent',
      agencyId: parsed.agencyId,
      agencyName: typeof parsed.agencyName === 'string' ? parsed.agencyName : '',
      role: parsed.role,
      lastVerifiedAt:
        typeof parsed.lastVerifiedAt === 'string'
          ? parsed.lastVerifiedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeCachedCloudSession(
  session: CachedCloudSession | null,
  storage?: Storage
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return;
    if (session) {
      store.setItem(CLOUD_SESSION_CACHE_KEY, JSON.stringify(session));
    } else {
      store.removeItem(CLOUD_SESSION_CACHE_KEY);
    }
  } catch {
    // Ignore storage quota/restriction errors
  }
}

export function readPendingOwnerSignupMeta(storage?: Storage): PendingOwnerSignupMeta | null {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return null;
    const raw = store.getItem(PENDING_SIGNUP_META_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PendingOwnerSignupMeta;
  } catch {
    return null;
  }
}

export function writePendingOwnerSignupMeta(
  meta: PendingOwnerSignupMeta | null,
  storage?: Storage
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return;
    if (meta) {
      store.setItem(PENDING_SIGNUP_META_KEY, JSON.stringify(meta));
    } else {
      store.removeItem(PENDING_SIGNUP_META_KEY);
    }
  } catch {
    // Ignore
  }
}

/** Synthesize a UI `AuthUser` object from a cached cloud session so all screens share one shape. */
export function cloudSessionToAuthUser(session: CachedCloudSession): AuthUser {
  return {
    id: session.userId,
    username: session.email || session.agentName,
    displayName: session.agentName,
    role: session.role,
    phone: '',
    password: { saltHex: '', hashHex: '', iterations: 0 },
    active: true,
    createdAt: session.lastVerifiedAt,
  };
}

function isNetworkUnavailable(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

async function fetchProfileAndAgency(
  userId: string,
  fallbackEmail: string
): Promise<CloudAuthResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Cloud sync is not configured.' };

  const { data: profile, error: profErr } = await client
    .from('profiles')
    .select('id, agency_id, role, agent_name, email, is_active')
    .eq('id', userId)
    .maybeSingle();

  if (profErr) {
    return { ok: false, error: profErr.message || 'Could not load account profile.' };
  }
  if (!profile) {
    return { ok: false, error: 'ACCOUNT_PROFILE_MISSING' };
  }
  if (!profile.is_active) {
    await client.auth.signOut().catch(() => undefined);
    return { ok: false, error: 'This account is disabled. Contact the agency owner.' };
  }

  let agencyName = '';
  const { data: agency } = await client
    .from('agencies')
    .select('name')
    .eq('id', profile.agency_id)
    .maybeSingle();
  if (agency?.name) {
    agencyName = String(agency.name);
  }

  const session: CachedCloudSession = {
    userId: String(profile.id),
    email: String(profile.email || fallbackEmail || ''),
    agentName: String(profile.agent_name || fallbackEmail || 'Agent'),
    agencyId: String(profile.agency_id),
    agencyName,
    role: profile.role === 'owner' ? 'owner' : 'staff',
    lastVerifiedAt: new Date().toISOString(),
  };
  writeCachedCloudSession(session);
  return { ok: true, session };
}

export async function cloudSignIn(email: string, password: string): Promise<CloudAuthResult> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { ok: false, error: 'Enter both email and password.' };
  }
  if (!isCloudSyncConfigured()) {
    return { ok: false, error: 'Cloud sync is not configured.' };
  }
  if (isNetworkUnavailable()) {
    return { ok: false, error: 'You are offline. Reconnect to sign in to your cloud account.' };
  }
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Cloud sync is not configured.' };

  const { data, error } = await client.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });
  if (error || !data.user) {
    const msg = error?.message ?? 'Invalid email or password.';
    if (/confirm/i.test(msg)) {
      return {
        ok: false,
        needsEmailConfirmation: true,
        error: 'Please confirm your email address before signing in.',
      };
    }
    return { ok: false, error: msg };
  }

  let profileRes = await fetchProfileAndAgency(data.user.id, data.user.email ?? cleanEmail);

  // If user confirmed email after sign-up and profile row wasn't created yet, complete RPC automatically
  if (!profileRes.ok && profileRes.error === 'ACCOUNT_PROFILE_MISSING') {
    const pending = readPendingOwnerSignupMeta();
    if (pending && pending.email.toLowerCase() === cleanEmail) {
      const { error: rpcErr } = await client.rpc('create_agency_and_owner', {
        p_agency_name: pending.agencyName,
        p_owner_name: pending.ownerName,
        p_phone: pending.phone,
        p_address: pending.address,
        p_username: cleanEmail.split('@')[0],
      });
      if (!rpcErr) {
        writePendingOwnerSignupMeta(null);
        profileRes = await fetchProfileAndAgency(data.user.id, data.user.email ?? cleanEmail);
      } else {
        return { ok: false, error: `Could not finish agency setup: ${rpcErr.message}` };
      }
    } else {
      return {
        ok: false,
        needsAgencySetup: true,
        error:
          'Your email is verified, but your agency profile is not set up yet. Enter your agency details below to finish.',
      };
    }
  }

  return profileRes;
}

export async function cloudSignUpOwner(params: {
  agentName: string;
  agencyName: string;
  address: string;
  phone: string;
  email: string;
  password: string;
}): Promise<CloudAuthResult> {
  const cleanEmail = params.email.trim().toLowerCase();
  const agentName = params.agentName.trim();
  const agencyName = params.agencyName.trim();
  const address = params.address.trim();
  const phone = params.phone.trim();

  if (!agentName) return { ok: false, error: 'Agent / Owner Name is required.' };
  if (!agencyName) return { ok: false, error: 'Agency Name is required.' };
  if (!address) return { ok: false, error: 'Address is required.' };
  if (!phone) return { ok: false, error: 'Phone number is required.' };
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  if (params.password.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters.' };
  }
  if (isNetworkUnavailable()) {
    return { ok: false, error: 'You are offline. Connect to the internet to create a cloud agency.' };
  }

  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Cloud sync is not configured.' };

  const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
  const { data, error } = await client.auth.signUp({
    email: cleanEmail,
    password: params.password,
    options: { emailRedirectTo: redirectTo },
  });

  if (error) {
    const msg = error.message || 'Sign-up failed.';
    if (/already|registered|exists/i.test(msg)) {
      return { ok: false, error: 'An account with this email already exists. Try Sign In instead.' };
    }
    return { ok: false, error: msg };
  }

  // Supabase may return an obfuscated user with empty identities for duplicate emails
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return {
      ok: false,
      error: 'An account with this email already exists. Try Sign In or Forgot Password.',
    };
  }

  if (!data.session || !data.user) {
    // Email confirmation required before a session is issued
    writePendingOwnerSignupMeta({
      email: cleanEmail,
      agencyName,
      ownerName: agentName,
      phone,
      address,
    });
    return {
      ok: false,
      needsEmailConfirmation: true,
      error:
        'Check your email and click the confirmation link, then return here and Sign In to finish creating your agency.',
    };
  }

  const { error: rpcErr } = await client.rpc('create_agency_and_owner', {
    p_agency_name: agencyName,
    p_owner_name: agentName,
    p_phone: phone,
    p_address: address,
    p_username: cleanEmail.split('@')[0],
  });

  if (rpcErr) {
    return { ok: false, error: rpcErr.message || 'Could not initialize cloud agency.' };
  }

  writePendingOwnerSignupMeta(null);
  return fetchProfileAndAgency(data.user.id, cleanEmail);
}

/**
 * Finish atomic Owner agency/profile creation when a user confirmed their email on a
 * different device/browser (or after clearing localStorage) so they are never stuck
 * without a `public.profiles` row.
 */
export async function cloudCompleteOwnerAgencySetup(params: {
  agentName: string;
  agencyName: string;
  address: string;
  phone: string;
}): Promise<CloudAuthResult> {
  const agentName = params.agentName.trim();
  const agencyName = params.agencyName.trim();
  const address = params.address.trim();
  const phone = params.phone.trim();

  if (!agentName) return { ok: false, error: 'Agent / Owner Name is required.' };
  if (!agencyName) return { ok: false, error: 'Agency Name is required.' };
  if (!address) return { ok: false, error: 'Address is required.' };
  if (!phone) return { ok: false, error: 'Phone number is required.' };
  if (isNetworkUnavailable()) {
    return { ok: false, error: 'You are offline. Connect to finish agency setup.' };
  }

  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Cloud sync is not configured.' };

  const { data: userData, error: userErr } = await client.auth.getUser();
  if (userErr || !userData?.user) {
    return { ok: false, error: 'Session expired. Please sign in again.' };
  }

  const email = (userData.user.email ?? '').toLowerCase();
  const { error: rpcErr } = await client.rpc('create_agency_and_owner', {
    p_agency_name: agencyName,
    p_owner_name: agentName,
    p_phone: phone,
    p_address: address,
    p_username: email ? email.split('@')[0] : '',
  });
  if (rpcErr) {
    return { ok: false, error: rpcErr.message || 'Could not finish agency setup.' };
  }

  writePendingOwnerSignupMeta(null);
  return fetchProfileAndAgency(userData.user.id, email);
}

export async function cloudRequestPasswordReset(
  email: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  if (isNetworkUnavailable()) {
    return { ok: false, error: 'You are offline. Reconnect to send a password reset email.' };
  }
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Cloud sync is not configured.' };

  const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
  const { error } = await client.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
  if (error) return { ok: false, error: error.message || 'Could not send reset email.' };
  return { ok: true };
}

export async function cloudVerifyRecoveryOtp(
  email: string,
  token: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanToken = token.trim();
  if (!cleanEmail || !/^\d{6}$/.test(cleanToken)) {
    return { ok: false, error: 'Enter your email and the 6-digit recovery code.' };
  }
  if (isNetworkUnavailable()) {
    return { ok: false, error: 'You are offline. Reconnect to verify your recovery code.' };
  }
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Cloud sync is not configured.' };

  const { error } = await client.auth.verifyOtp({
    email: cleanEmail,
    token: cleanToken,
    type: 'recovery',
  });
  if (error) return { ok: false, error: error.message || 'Invalid or expired 6-digit code.' };
  return { ok: true };
}

export async function cloudUpdatePassword(
  newPassword: string
): Promise<{ ok: boolean; error?: string }> {
  if (newPassword.length < 6) {
    return { ok: false, error: 'New password must be at least 6 characters.' };
  }
  if (isNetworkUnavailable()) {
    return { ok: false, error: 'You are offline. Reconnect to update your password.' };
  }
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Cloud sync is not configured.' };

  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) return { ok: false, error: error.message || 'Could not update password.' };
  return { ok: true };
}

export async function cloudSignOut(): Promise<void> {
  writeCachedCloudSession(null);
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.auth.signOut();
  } catch {
    // Offline sign-out still clears cached local session safely
  }
}

export async function cloudRefreshSessionIfOnline(
  fallback: CachedCloudSession | null
): Promise<CachedCloudSession | null> {
  const client = getSupabaseClient();
  if (!client || isNetworkUnavailable()) {
    return fallback;
  }
  try {
    const { data, error } = await client.auth.getSession();
    if (error) return fallback;
    if (!data.session?.user) {
      // Only keep cached session when offline/network error; online explicit no-session clears it
      return fallback;
    }
    const res = await fetchProfileAndAgency(
      data.session.user.id,
      data.session.user.email ?? fallback?.email ?? ''
    );
    if (res.ok) return res.session;
    return fallback;
  } catch {
    return fallback;
  }
}

/** Owner-only invocation of the `create-staff-user` Edge Function. */
export async function cloudCreateStaffAccount(params: {
  displayName: string;
  email: string;
  phone?: string;
  password: string;
}): Promise<{ ok: boolean; error?: string; email?: string }> {
  if (isNetworkUnavailable()) {
    return { ok: false, error: 'You are offline. Connect to create a cloud Staff account.' };
  }
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Cloud sync is not configured.' };
  }
  const displayName = params.displayName.trim();
  const email = params.email.trim().toLowerCase();
  const phone = (params.phone ?? '').trim();
  const password = params.password;

  if (!displayName) return { ok: false, error: 'Staff name is required.' };
  if (!email || !email.includes('@')) return { ok: false, error: 'Enter a valid email address.' };
  if (password.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters.' };
  }

  const { data: sessionData } = await client.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    return { ok: false, error: 'Session expired. Sign out and sign back in online as Owner.' };
  }

  const { data, error } = await client.functions.invoke('create-staff-user', {
    body: { displayName, email, phone, password },
    headers: { Authorization: `Bearer ${token}` },
  });

  if (error) {
    let msg = error.message || 'Could not create staff account.';
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        const parsed = (await ctx.json()) as { error?: string };
        if (parsed?.error) msg = parsed.error;
      }
    } catch {
      // keep fallback message
    }
    return { ok: false, error: msg };
  }

  const resp = data as { ok?: boolean; error?: string; user?: { email?: string } } | null;
  if (!resp?.ok) {
    return { ok: false, error: resp?.error || 'Could not create staff account.' };
  }
  return { ok: true, email: resp.user?.email ?? email };
}
