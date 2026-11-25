// @ts-nocheck
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Helper to parse dates like "9/28/22", "8-24-23", "08/29/2024", or ISO
function parseDate(dateStr) {
  if (!dateStr) return null;
  const s = String(dateStr).trim();
  if (!s || s === 'None' || s === 'N/A') return null;

  // If already ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // Split by slash or dash
  const parts = s.split(/[\/\-]/);
  if (parts.length === 3) {
    let month = parseInt(parts[0], 10);
    let day = parseInt(parts[1], 10);
    let year = parseInt(parts[2], 10);

    if (year < 100) {
      year += year < 70 ? 2000 : 1900;
    }

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1900) {
      const mm = String(month).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      return `${year}-${mm}-${dd}`;
    }
  }

  // Fallback to Date parser
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    return d.toISOString().split('T')[0];
  }
  return null;
}

// Helper to parse address into city, state, zip
function parseAddress(addrStr) {
  const result = {
    address: addrStr ? String(addrStr).trim() : '',
    city: '',
    state: 'FL',
    zip: ''
  };

  if (!result.address) return result;

  // Normalize "Molina" -> "Molino"
  result.address = result.address.replace(/\bMolina\b/gi, 'Molino');

  // Match 5-digit zip code (FL zips start with 3)
  const zipMatch = result.address.match(/\b(3\d{4}(?:-\d{4})?)\b/);
  if (zipMatch) {
    result.zip = zipMatch[1];
  }

  const ctKeywords = [
    'pensacola', 'panama city', 'destin', 'fort walton beach', 'fort walton', 'ft walton',
    'crestview', 'milton', 'navarre', 'pace', 'gulf breeze', 'niceville', 'defuniak', 'defuniak springs',
    'marianna', 'bonifay', 'chipley', 'cantonment', 'santa rosa beach', 'santa rosa', 'miramar beach',
    'perdido', 'perdido key', 'escambia', 'okaloosa', 'walton county', 'bay county', 'lynn haven',
    'valparaiso', 'mary esther', 'century', 'molino', 'molina', 'jay', 'mexico beach',
    'wewahitchka', 'port st joe', 'baker', 'freeport', 'rosemary beach', 'seaside', 'alys beach', 'grayton beach'
  ];

  const addrLower = result.address.toLowerCase();
  const isCt = (result.zip && (result.zip.startsWith('324') || result.zip.startsWith('325'))) ||
    ctKeywords.some(kw => addrLower.includes(kw));

  // Known cities in Florida (longest first)
  const knownCities = [
    ...ctKeywords,
    'miami beach', 'miami lakes', 'miami gardens', 'miami shores', 'north miami', 'south miami', 'miami',
    'fort lauderdale', 'pompano beach', 'hollywood', 'coral gables', 'doral', 'hialeah',
    'west palm beach', 'boca raton', 'delray beach', 'port st lucie', 'tampa', 'st petersburg',
    'clearwater', 'orlando', 'kissimmee', 'jacksonville', 'tallahassee', 'fort myers', 'naples',
    'sarasota', 'bradenton', 'gainesville', 'ocala', 'lakeland', 'daytona beach'
  ].sort((a, b) => b.length - a.length);

  for (const c of knownCities) {
    if (isCt && !ctKeywords.includes(c)) continue;
    const regex = new RegExp(`\\b${c.replace('.', '\\.')}\\b`, 'i');
    if (regex.test(addrLower)) {
      const norm = (c === 'molina') ? 'molino' : c;
      result.city = norm.split(' ').map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      break;
    }
  }

  // If not matched by known cities, try regex match: e.g. "..., City, FL 12345" or "Ave City, FL 12345"
  if (!result.city) {
    const rxList = [
      /,\s*([^,]+),\s*([A-Z]{2})\s*(\d{5}(?:-\d{4})?)?$/i,
      /(?:^|[\s,])([^,]+),\s*([A-Z]{2})\s*(\d{5}(?:-\d{4})?)?$/i,
      /(?:^|[\s,])([A-Za-z\s.]+?)\s+([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/i
    ];
    for (const rx of rxList) {
      const match = result.address.match(rx);
      if (match) {
        let candidate = match[1].trim();
        candidate = candidate.replace(/^(?:.*?\b(?:ave|avenue|st|street|dr|drive|rd|road|blvd|lane|ln|ct|court|way|loop|cir|hwy|highway|pkwy)\b\s*)/i, '').trim();
        if (candidate.length >= 3 && !/\d/.test(candidate)) {
          result.city = candidate.split(' ').map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
          if (match[2]) result.state = match[2].trim().toUpperCase();
          if (match[3] && !result.zip) result.zip = match[3].trim();
          break;
        }
      }
    }
  }

  // Strict Fallback Safeguard: never default to Miami if in CT
  if (!result.city) {
    result.city = isCt ? 'Pensacola' : 'Miami';
  }

  return result;
}

// Common Spanish/English first-name & nickname canonicalization for PA matching
const FIRST_NAME_CANONICAL: Record<string, string> = {
  pedro: 'peter',
  peter: 'peter',
  pete: 'peter',
  jose: 'joseph',
  joseph: 'joseph',
  joe: 'joseph',
  joey: 'joseph',
  pepe: 'joseph',
  juan: 'john',
  john: 'john',
  johnny: 'john',
  jon: 'john',
  carlos: 'charles',
  charles: 'charles',
  charlie: 'charles',
  miguel: 'michael',
  michael: 'michael',
  mike: 'michael',
  roberto: 'robert',
  robert: 'robert',
  rob: 'robert',
  bob: 'robert',
  ricardo: 'richard',
  richard: 'richard',
  rick: 'richard',
  rich: 'richard',
  eduardo: 'edward',
  edward: 'edward',
  ed: 'edward',
  eddie: 'edward',
  guillermo: 'william',
  william: 'william',
  will: 'william',
  bill: 'william',
  jorge: 'george',
  george: 'george',
  luis: 'louis',
  louis: 'louis',
  francisco: 'frank',
  frank: 'frank',
  enrique: 'henry',
  henry: 'henry',
  alejandro: 'alexander',
  alexander: 'alexander',
  alex: 'alexander',
  daniel: 'daniel',
  dan: 'daniel',
  danny: 'daniel',
  christopher: 'christopher',
  cristobal: 'christopher',
  chris: 'christopher',
  jacob: 'jacob',
  jacobo: 'jacob',
  jake: 'jacob',
  jakey: 'jacob',
  joshua: 'joshua',
  josue: 'joshua',
  josh: 'joshua',
  gregory: 'gregory',
  gregorio: 'gregory',
  greg: 'gregory',
  david: 'david',
  dave: 'david',
  andres: 'andrew',
  andrew: 'andrew',
  andy: 'andrew',
  antonio: 'anthony',
  anthony: 'anthony',
  tony: 'anthony',
  manuel: 'manuel',
  manny: 'manuel',
  rafael: 'rafael',
  rafa: 'rafael',
  ralph: 'rafael',
  cristian: 'christian',
  christian: 'christian',
  mateo: 'matthew',
  matthew: 'matthew',
  matt: 'matthew',
  nicolas: 'nicholas',
  nicholas: 'nicholas',
  nick: 'nicholas',
  esteban: 'steven',
  steven: 'steven',
  stephen: 'steven',
  steve: 'steven',
  tomas: 'thomas',
  thomas: 'thomas',
  tom: 'thomas',
  tommy: 'thomas',
  samuel: 'samuel',
  sam: 'samuel',
  gabriel: 'gabriel',
  gabe: 'gabriel',
  javier: 'javier',
  xavier: 'javier',
  pablo: 'paul',
  paul: 'paul',
};

function normalizePersonName(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.'’]/g, '')
    .replace(/[-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalFirstName(token: string): string {
  return FIRST_NAME_CANONICAL[token] || token;
}

function isAdjusterRole(role?: string | null): boolean {
  if (!role) return true;
  const lower = String(role).toLowerCase().trim();
  return !(
    lower.includes('assistant') ||
    lower.includes('apprentice') ||
    lower.includes('coordinator') ||
    lower.includes('office') ||
    lower === 'admin'
  );
}

function scoreCanonicalPa(pa: any): number {
  let score = 0;
  if (pa.is_active !== false) score += 1000;
  if (pa.email && String(pa.email).trim()) score += 200;
  if (pa.phone && String(pa.phone).trim()) score += 100;
  if (isAdjusterRole(pa.role)) score += 30;
  const rawName = String(pa.name || '').trim();
  if (!/[,/&;+]/.test(rawName)) score += 150;
  const tokens = normalizePersonName(rawName).split(' ').filter(Boolean);
  if (tokens.length >= 2) score += 80;
  return score;
}

function matchSinglePaCandidate(candidateRaw: string, preparedPas: any[]): { pa: any | null; ambiguous?: boolean } {
  const norm = normalizePersonName(candidateRaw);
  const tokens = norm.split(' ').filter(Boolean);
  if (tokens.length === 0) return { pa: null };

  const candFirst = canonicalFirstName(tokens[0]);
  // Prefer clean single-person PA records (ignore legacy multi-name stubs like "Ivan, Peter")
  const cleanPas = preparedPas.filter((p) => !p.isMultiStub);

  if (tokens.length === 1) {
    // 1. Match by canonical first name or exact single-word name
    const firstMatches = cleanPas.filter(
      (p) => p.norm === norm || (p.tokens.length > 0 && p.canonFirst === candFirst)
    );
    if (firstMatches.length > 0) {
      // Ambiguity check: only ambiguous if matches have 2+ DISTINCT non-empty last names
      const distinctLastNames = new Set(
        firstMatches
          .filter((p) => p.tokens.length >= 2)
          .map((p) => p.tokens[p.tokens.length - 1])
      );
      if (distinctLastNames.size > 1) {
        return { pa: null, ambiguous: true };
      }
      return { pa: firstMatches[0] };
    }

    // 2. Fallback: unique last-name match (e.g. "Myers" -> "David Myers")
    const lastMatches = cleanPas.filter(
      (p) => p.tokens.length >= 2 && p.tokens[p.tokens.length - 1] === tokens[0]
    );
    if (lastMatches.length > 0) {
      const distinctFirstNames = new Set(lastMatches.map((p) => p.canonFirst));
      if (distinctFirstNames.size > 1) {
        return { pa: null, ambiguous: true };
      }
      return { pa: lastMatches[0] };
    }

    return { pa: null };
  }

  // Multi-word candidate (e.g. "Pedro Ramos", "Peter Ramos", "David M.", "Jacob S")
  const candRest = tokens.slice(1).join(' ');
  const candLast = tokens[tokens.length - 1];

  // Tier 1: Exact normalized match OR canonical first name + exact remaining tokens
  // (Groups "Pedro Ramos" and "Peter Ramos" together so the highest-ranked canonical record wins)
  const fullMatches = cleanPas.filter(
    (p) =>
      p.norm === norm ||
      (p.tokens.length >= 2 && p.canonFirst === candFirst && p.tokens.slice(1).join(' ') === candRest)
  );
  if (fullMatches.length > 0) {
    return { pa: fullMatches[0] };
  }

  // Tier 2: Canonical first name + exact last token (ignores middle names/initials)
  const firstLastMatches = cleanPas.filter(
    (p) =>
      p.tokens.length >= 2 &&
      p.canonFirst === candFirst &&
      p.tokens[p.tokens.length - 1] === candLast
  );
  if (firstLastMatches.length > 0) {
    return { pa: firstLastMatches[0] };
  }

  // Tier 3: First name + last-name initial (e.g. "David M." -> "David Martinez" or vice-versa)
  if (candLast.length === 1 || cleanPas.some((p) => p.tokens.length >= 2 && p.tokens[p.tokens.length - 1].length === 1)) {
    const initialMatches = cleanPas.filter((p) => {
      if (p.tokens.length < 2 || p.canonFirst !== candFirst) return false;
      const paLast = p.tokens[p.tokens.length - 1];
      return (
        (candLast.length === 1 && paLast.startsWith(candLast)) ||
        (paLast.length === 1 && candLast.startsWith(paLast))
      );
    });
    if (initialMatches.length > 0) {
      const distinctFullLasts = new Set(
        initialMatches
          .map((p) => p.tokens[p.tokens.length - 1])
          .filter((l) => l.length > 1)
      );
      if (distinctFullLasts.size > 1) {
        return { pa: null, ambiguous: true };
      }
      return { pa: initialMatches[0] };
    }
  }

  return { pa: null };
}

function findExistingPublicAdjuster(
  rawAdjuster: string,
  allPas: any[]
): { pa: any | null; status: 'matched' | 'ambiguous' | 'unmatched' } {
  const trimmed = String(rawAdjuster || '').trim();
  if (!trimmed || !Array.isArray(allPas) || allPas.length === 0) {
    return { pa: null, status: 'unmatched' };
  }

  const preparedPas = allPas
    .map((pa) => {
      const norm = normalizePersonName(pa.name || '');
      const tokens = norm.split(' ').filter(Boolean);
      return {
        ...pa,
        norm,
        tokens,
        canonFirst: tokens.length > 0 ? canonicalFirstName(tokens[0]) : '',
        isMultiStub: /[,/&;+]/.test(String(pa.name || '')),
        score: scoreCanonicalPa(pa),
      };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });

  // 1. Try matching the full string first (only when it isn't a delimited list)
  if (!/[,/&;+]/.test(trimmed)) {
    const direct = matchSinglePaCandidate(trimmed, preparedPas);
    if (direct.pa) return { pa: direct.pa, status: 'matched' };
    if (direct.ambiguous) return { pa: null, status: 'ambiguous' };
    return { pa: null, status: 'unmatched' };
  }

  // 2. For multi-adjuster cells (e.g. "Chris / Joshua", "David F., Ivan", "Peter, Gregory"),
  // split into individual names and match against existing canonical PAs without ever creating stubs.
  const parts = trimmed
    .split(/[,/&;+]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  let sawAmbiguous = false;
  for (const part of parts) {
    const res = matchSinglePaCandidate(part, preparedPas);
    if (res.pa) return { pa: res.pa, status: 'matched' };
    if (res.ambiguous) sawAmbiguous = true;
  }

  return { pa: null, status: sawAmbiguous ? 'ambiguous' : 'unmatched' };
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const payload = await req.json();
    const {
      adjuster,
      client,
      phone,
      email,
      carrier,
      address,
      policyNumber,
      claimNumber,
      typeOfLoss,
      dateOfLoss,
      createInitialEvent = false,
      testOnly = false
    } = payload;

    if (testOnly) {
      return new Response(JSON.stringify({
        status: 'ok',
        message: 'Connection test successful (no claim created).'
      }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const trimmedClaimNumber = claimNumber ? String(claimNumber).trim() : '';
    if (!trimmedClaimNumber) {
      return new Response(JSON.stringify({ error: "claimNumber is required" }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    // 1. Check if Claim already exists
    const { data: existingClaim } = await supabaseAdmin
      .from('claims')
      .select('id, claim_number')
      .eq('claim_number', trimmedClaimNumber)
      .maybeSingle();

    if (existingClaim) {
      return new Response(JSON.stringify({
        status: 'already_exists',
        message: `Claim ${trimmedClaimNumber} already exists in database.`,
        claimId: existingClaim.id,
        claimNumber: existingClaim.claim_number
      }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // 2. Insured: Find or create (strictly respecting the Client name from the Master List)
    let insuredId = null;
    const clientName = client ? String(client).trim() : 'Unnamed Client';
    const clientPhone = phone ? String(phone).trim() : null;
    const clientEmail = email ? String(email).trim() : null;

    if (clientName) {
      // Use limit(1) instead of maybeSingle() so multiple rows with the same name never cause PGRST116 duplicates
      const { data: existingInsuredList } = await supabaseAdmin
        .from('insureds')
        .select('id, name, phone, email')
        .ilike('name', clientName)
        .order('created_at', { ascending: true })
        .limit(1);

      const existingInsured = existingInsuredList && existingInsuredList.length > 0 ? existingInsuredList[0] : null;

      if (existingInsured) {
        insuredId = existingInsured.id;
        // Keep phone / email up to date if they were missing
        const updates: Record<string, string> = {};
        if (clientPhone && !existingInsured.phone) updates.phone = clientPhone;
        if (clientEmail && !existingInsured.email) updates.email = clientEmail;
        if (Object.keys(updates).length > 0) {
          await supabaseAdmin.from('insureds').update(updates).eq('id', insuredId);
        }
      } else {
        // Create new insured with exact name, phone, and email from the sheet
        const { data: newInsured, error: insuredErr } = await supabaseAdmin
          .from('insureds')
          .insert({
            name: clientName,
            phone: clientPhone,
            email: clientEmail
          })
          .select('id')
          .single();

        if (!insuredErr && newInsured) {
          insuredId = newInsured.id;
        }
      }
    }

    // 3. Public Adjuster: Strictly match against existing PAs (NEVER auto-create duplicate PA actors on sync)
    let publicAdjusterId = null;
    let matchedPaName: string | null = null;
    let paMatchNote = '';
    const rawPaName = adjuster ? String(adjuster).trim() : '';

    if (rawPaName) {
      const { data: allPas } = await supabaseAdmin
        .from('public_adjusters')
        .select('id, name, email, phone, role, is_active, created_at');

      const matchResult = findExistingPublicAdjuster(rawPaName, allPas || []);

      if (matchResult.pa) {
        publicAdjusterId = matchResult.pa.id;
        matchedPaName = matchResult.pa.name;
        if (/[,/&;+]/.test(rawPaName)) {
          paMatchNote = `\nSheet Adjuster: "${rawPaName}" (matched to ${matchResult.pa.name})`;
        }
      } else if (matchResult.status === 'ambiguous') {
        paMatchNote = `\nSheet Adjuster: "${rawPaName}" (multiple matching PAs found — please select from dropdown)`;
      } else {
        paMatchNote = `\nSheet Adjuster: "${rawPaName}" (no existing PA matched — please select from dropdown)`;
      }
    }

    // 4. Address & Date parsing
    const parsedAddr = parseAddress(address);
    const parsedDol = parseDate(dateOfLoss);

    // 5. Insert Claim
    const claimPayload = {
      claim_number: trimmedClaimNumber,
      policy_number: policyNumber ? String(policyNumber).trim() : null,
      carrier: carrier ? String(carrier).trim() : 'Unknown Carrier',
      type_of_loss: typeOfLoss ? String(typeOfLoss).trim() : 'Water Damage',
      property_address: parsedAddr.address || 'Address pending',
      city: parsedAddr.city || (parsedAddr.zip && (parsedAddr.zip.startsWith('324') || parsedAddr.zip.startsWith('325')) ? 'Pensacola' : 'Miami'),
      state: parsedAddr.state || 'FL',
      zip_code: parsedAddr.zip || null,
      date_of_loss: parsedDol,
      status: 'Open',
      insured_id: insuredId,
      public_adjuster_id: publicAdjusterId,
      notes: `Imported via Google Sheets sync on ${new Date().toISOString()}${paMatchNote}`
    };

    const { data: createdClaim, error: claimInsertErr } = await supabaseAdmin
      .from('claims')
      .insert(claimPayload)
      .select()
      .single();

    if (claimInsertErr) {
      throw new Error(`Database error creating claim: ${claimInsertErr.message}`);
    }

    // 6. Optional: Create Initial Inspection Event in Stage 1
    let createdEventId = null;
    if (createInitialEvent) {
      const { data: event, error: eventErr } = await supabaseAdmin
        .from('events')
        .insert({
          claim_id: createdClaim.id,
          event_type: 'Initial Inspection',
          status: 'coordinating',
          coordination_stage: '1_awaiting_carrier_slots',
          location: createdClaim.property_address
        })
        .select('id')
        .single();

      if (!eventErr && event) {
        createdEventId = event.id;

        // Add participants
        if (insuredId) {
          await supabaseAdmin.from('event_participants').insert({
            event_id: event.id,
            participant_type: 'insured',
            role_type: 'actor',
            insured_id: insuredId
          });
        }
        if (publicAdjusterId) {
          await supabaseAdmin.from('event_participants').insert({
            event_id: event.id,
            participant_type: 'public_adjuster',
            role_type: 'staff',
            public_adjuster_id: publicAdjusterId
          });
        }

        // Add initial coordination log
        await supabaseAdmin.from('coordination_logs').insert({
          event_id: event.id,
          contact_target: 'internal',
          contact_target_name: 'Google Sheets Integration',
          channel: 'other',
          notes: `Claim and Initial Inspection event automatically created from Google Sheets sync.`
        });
      }
    }

    return new Response(JSON.stringify({
      status: 'created',
      message: `Claim ${trimmedClaimNumber} successfully created`,
      claimId: createdClaim.id,
      claimNumber: createdClaim.claim_number,
      publicAdjusterId,
      matchedPaName,
      eventId: createdEventId
    }), {
      status: 201,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });

  } catch (err) {
    console.error("Error in sync-sheet-claim:", err);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});
