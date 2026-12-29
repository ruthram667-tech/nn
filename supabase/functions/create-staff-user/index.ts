import { createClient } from 'jsr:@supabase/supabase-js@2';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface CreateStaffBody {
  email?: string;
  password?: string;
  displayName?: string;
  username?: string;
  phone?: string;
  address?: string;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function getEnvAny(keys: string[]): string | undefined {
  for (const key of keys) {
    const val = Deno.env.get(key)?.trim();
    if (val) return val;
  }
  return undefined;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405);
  }

  const supabaseUrl = getEnvAny(['SUPABASE_URL']);
  // Supports both modern Supabase API keys (sb_publishable_* / sb_secret_*) and legacy env names
  const publishableKey = getEnvAny([
    'SUPABASE_PUBLISHABLE_KEY',
    'SB_PUBLISHABLE_KEY',
    'SUPABASE_ANON_KEY',
  ]);
  const secretKey = getEnvAny([
    'SUPABASE_SECRET_KEY',
    'SB_SECRET_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
  ]);

  if (!supabaseUrl || !publishableKey || !secretKey) {
    return jsonResponse(
      { error: 'Server misconfigured: missing Supabase URL or API keys.' },
      500
    );
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return jsonResponse({ error: 'Unauthorized: missing Bearer token.' }, 401);
  }

  // Validate caller JWT explicitly using getUser() (never rely only on gateway verify_jwt)
  const callerClient = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userErr } = await callerClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    return jsonResponse({ error: 'Unauthorized: invalid or expired session.' }, 401);
  }

  const adminClient = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Authorize caller strictly from public.profiles (never trust client-supplied role or agency_id)
  const { data: ownerProfile, error: profileErr } = await adminClient
    .from('profiles')
    .select('id, agency_id, role, is_active')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (profileErr || !ownerProfile) {
    return jsonResponse({ error: 'Forbidden: caller profile not found.' }, 403);
  }
  if (!ownerProfile.is_active || ownerProfile.role !== 'owner') {
    return jsonResponse(
      { error: 'Forbidden: only an active Owner can create Staff accounts.' },
      403
    );
  }

  let body: CreateStaffBody;
  try {
    body = (await req.json()) as CreateStaffBody;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const email = (body.email ?? '').trim().toLowerCase();
  const password = body.password ?? '';
  const displayName = (body.displayName ?? '').trim();
  const username = (body.username ?? '').trim().toLowerCase();
  const phone = (body.phone ?? '').trim();
  const address = (body.address ?? '').trim();

  if (!email || !email.includes('@')) {
    return jsonResponse({ error: 'A valid email address is required.' }, 400);
  }
  if (password.length < 6) {
    return jsonResponse({ error: 'Password must be at least 6 characters.' }, 400);
  }
  if (!displayName) {
    return jsonResponse({ error: 'Display name is required.' }, 400);
  }

  // Create Auth account with server-only app_metadata (never user_metadata)
  const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: {
      role: 'staff',
      agency_id: ownerProfile.agency_id,
    },
  });

  if (createErr || !created?.user) {
    const msg = createErr?.message ?? 'Failed to create Staff auth account.';
    const isDuplicate = /already|exists|registered|duplicate/i.test(msg);
    return jsonResponse({ error: msg }, isDuplicate ? 409 : 400);
  }

  const newUserId = created.user.id;

  // Insert matching public.profiles row; roll back Auth user on any failure
  const { error: insertProfileErr } = await adminClient.from('profiles').insert({
    id: newUserId,
    agency_id: ownerProfile.agency_id,
    role: 'staff',
    agent_name: displayName,
    username,
    email,
    phone,
    address,
    is_active: true,
  });

  if (insertProfileErr) {
    await adminClient.auth.admin.deleteUser(newUserId).catch(() => undefined);
    const isDupUsername = insertProfileErr.code === '23505';
    return jsonResponse(
      {
        error: isDupUsername
          ? 'A staff user with that username already exists in your agency.'
          : `Failed to create staff profile: ${insertProfileErr.message}`,
      },
      isDupUsername ? 409 : 500
    );
  }

  return jsonResponse(
    {
      ok: true,
      user: {
        id: newUserId,
        email,
        displayName,
        username,
        phone,
        role: 'staff',
        agencyId: ownerProfile.agency_id,
      },
    },
    201
  );
});
