import { supabase, isSupabaseConfigured } from './supabase';
import { detectPropertyTimezone, cleanAddress } from './timezoneUtils';
import type { 
  PublicAdjuster, 
  CarrierRepresentative, 
  ExternalActor, 
  Insured,
  Claim, 
  CoordinationEvent, 
  CoordinationLog,
  SlotStatus,
  CoordinationStage,
  EventStatus,
  ParticipantRole,
  PaUnavailability
} from '../types';

async function parseEdgeFunctionError(error: any): Promise<string> {
  if (!error) return 'Error desconocido en Edge Function';
  if (error.context && typeof error.context.json === 'function') {
    try {
      const cloned = typeof error.context.clone === 'function' ? error.context.clone() : error.context;
      const body = await cloned.json();
      if (body?.error) return body.error;
      if (body?.message) return body.message;
      if (body?.warning) return body.warning;
    } catch (_) {
      try {
        const text = await error.context.text();
        if (text) return text;
      } catch (_) {}
    }
  }
  return error.message || String(error);
}

export const schedulingService = {
  // Toggle Tarp Removal Coordination
  async toggleTarpRemovalCoordinated(eventId: string, coordinated: boolean, notes?: string): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    const { error } = await supabase.from('events').update({
      tarp_removal_coordinated: coordinated,
      tarp_removal_coordinated_at: coordinated ? new Date().toISOString() : null,
      tarp_removal_notes: notes || null
    }).eq('id', eventId);
    if (error) {
      console.warn('Error updating tarp_removal_coordinated:', error.message);
      return false;
    }
    return true;
  },

  // 1. Obtener Public Adjusters
  async getPublicAdjusters(includeInactive = false): Promise<PublicAdjuster[]> {
    if (!isSupabaseConfigured) return [];
    let query = supabase.from('public_adjusters').select('*');
    if (!includeInactive) {
      query = query.eq('is_active', true);
    }
    const { data, error } = await query.order('name', { ascending: true });

    if (error) {
      console.warn('Error fetching public_adjusters:', error.message);
      return [];
    }

    return (data || []).map((row) => ({
      id: row.id,
      name: row.name,
      phone: row.phone || '',
      email: row.email || '',
      role: row.role,
      generalAvailability: row.general_availability || '',
      colorCode: row.color_code || '#0284c7',
      isActive: row.is_active,
    }));
  },

  // 2. Obtener Carrier Representatives
  async getCarrierReps(): Promise<CarrierRepresentative[]> {
    if (!isSupabaseConfigured) return [];
    const { data, error } = await supabase
      .from('carrier_representatives')
      .select('*')
      .order('name', { ascending: true });

    if (error) {
      console.warn('Error fetching carrier_representatives:', error.message);
      return [];
    }

    return (data || []).map((row) => ({
      id: row.id,
      carrierName: row.carrier_name,
      name: row.name,
      typeOfRepresentative: row.type_of_representative,
      phone: row.phone || '',
      email: row.email || '',
      company: row.company || '',
      notes: row.notes || '',
    }));
  },

  // 3. Obtener External Actors
  async getExternalActors(): Promise<ExternalActor[]> {
    if (!isSupabaseConfigured) return [];
    const { data, error } = await supabase
      .from('external_actors')
      .select('*')
      .order('name', { ascending: true });

    if (error) {
      console.warn('Error fetching external_actors:', error.message);
      return [];
    }

    return (data || []).map((row) => ({
      id: row.id,
      name: row.name,
      typeOfActor: row.type_of_actor,
      company: row.company || '',
      phone: row.phone || '',
      email: row.email || '',
      generalAvailability: row.general_availability || '',
      notes: row.notes || '',
    }));
  },

  // 3.1. Obtener Insureds (Clientes)
  async getInsureds(): Promise<Insured[]> {
    if (!isSupabaseConfigured) return [];
    const { data, error } = await supabase
      .from('insureds')
      .select('*')
      .order('name', { ascending: true });

    if (error) {
      console.warn('Error fetching insureds:', error.message);
      return [];
    }

    return (data || []).map((row) => ({
      id: row.id,
      name: row.name,
      phone: row.phone || '',
      email: row.email || '',
      generalAvailability: row.general_availability || '',
      notes: row.notes || '',
    }));
  },

  // 4. Obtener Claims con Insured, Carrier Reps y External Actors
  async getClaims(): Promise<Claim[]> {
    if (!isSupabaseConfigured) return [];
    const { data, error } = await supabase
      .from('claims')
      .select(`
        *,
        insured:insureds (*),
        public_adjuster:public_adjusters (*),
        carrier_reps:claim_carrier_representatives (
          *,
          carrier_rep:carrier_representatives (*)
        ),
        external_actors:claim_external_actors (
          *,
          external_actor:external_actors (*)
        )
      `)
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('Error fetching claims:', error.message);
      return [];
    }

    return (data || []).map((row) => ({
      id: row.id,
      insuredId: row.insured_id,
      publicAdjusterId: row.public_adjuster_id,
      carrier: row.carrier,
      claimNumber: row.claim_number,
      policyNumber: row.policy_number || '',
      typeOfLoss: row.type_of_loss,
      propertyAddress: cleanAddress(row.property_address),
      city: row.city || '',
      state: row.state || 'FL',
      zipCode: row.zip_code || '',
      dateOfLoss: row.date_of_loss,
      status: row.status,
      notes: row.notes || '',
      hasTarp: Boolean(row.has_tarp),
      timezone: detectPropertyTimezone(`${row.property_address || ''} ${row.city || ''} ${row.zip_code || ''} ${row.notes || ''}`),
      insured: row.insured ? {
        id: row.insured.id,
        name: row.insured.name,
        phone: row.insured.phone || '',
        email: row.insured.email || '',
        generalAvailability: row.insured.general_availability || '',
        notes: row.insured.notes || '',
      } : undefined,
      publicAdjuster: row.public_adjuster ? {
        id: row.public_adjuster.id,
        name: row.public_adjuster.name,
        phone: row.public_adjuster.phone || '',
        email: row.public_adjuster.email || '',
        role: row.public_adjuster.role || 'adjuster',
        generalAvailability: row.public_adjuster.general_availability || '',
        colorCode: row.public_adjuster.color_code || '#0284c7',
        isActive: row.public_adjuster.is_active ?? true,
      } : undefined,
      carrierReps: (row.carrier_reps || [])
        .map((cr: any) => cr.carrier_rep)
        .filter(Boolean)
        .map((r: any) => ({
          id: r.id,
          carrierName: r.carrier_name,
          name: r.name,
          typeOfRepresentative: r.type_of_representative,
          phone: r.phone,
          email: r.email,
          company: r.company,
          notes: r.notes,
        })),
      externalActors: (row.external_actors || [])
        .map((ea: any) => ea.external_actor)
        .filter(Boolean)
        .map((a: any) => ({
          id: a.id,
          name: a.name,
          typeOfActor: a.type_of_actor,
          company: a.company,
          phone: a.phone,
          email: a.email,
          generalAvailability: a.general_availability,
          notes: a.notes,
        })),
    }));
  },

  // 5. Obtener Eventos con Slots, Participantes, Reclamo y Bitácora
  async getEvents(): Promise<CoordinationEvent[]> {
    if (!isSupabaseConfigured) return [];
    const { data, error } = await supabase
      .from('events')
      .select(`
        *,
        claim:claims (
          *,
          insured:insureds (*),
          public_adjuster:public_adjusters (*)
        ),
        slots:event_slots (*),
        participants:event_participants (
          *,
          public_adjuster:public_adjusters (*),
          carrier_rep:carrier_representatives (*),
          external_actor:external_actors (*),
          insured:insureds (*)
        ),
        logs:coordination_logs (*)
      `)
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('Error fetching events:', error.message);
      return [];
    }

    return (data || []).map((row) => {
      const actorPaParticipants = (row.participants || []).filter((p: any) =>
        p.participant_type === 'public_adjuster' && (!p.role_type || p.role_type === 'actor')
      );
      // Prefer the participant matching the event's explicitly assigned PA (not a support PA)
      const paParticipant = (row.public_adjuster_id
        ? actorPaParticipants.find((p: any) => p.public_adjuster_id === row.public_adjuster_id)
        : undefined) || actorPaParticipants[0];
      const resolvedPaId = row.public_adjuster_id || paParticipant?.public_adjuster_id || row.claim?.public_adjuster_id || undefined;
      const resolvedPa = paParticipant?.public_adjuster ? {
        id: paParticipant.public_adjuster.id,
        name: paParticipant.public_adjuster.name,
        phone: paParticipant.public_adjuster.phone,
        email: paParticipant.public_adjuster.email,
        role: paParticipant.public_adjuster.role,
        generalAvailability: paParticipant.public_adjuster.general_availability,
        colorCode: paParticipant.public_adjuster.color_code,
        isActive: paParticipant.public_adjuster.is_active,
      } : (row.claim?.public_adjuster ? {
        id: row.claim.public_adjuster.id,
        name: row.claim.public_adjuster.name,
        phone: row.claim.public_adjuster.phone,
        email: row.claim.public_adjuster.email,
        role: row.claim.public_adjuster.role,
        generalAvailability: row.claim.public_adjuster.general_availability,
        colorCode: row.claim.public_adjuster.color_code,
        isActive: row.claim.public_adjuster.is_active,
      } : undefined);

      return {
        id: row.id,
        claimId: row.claim_id,
        publicAdjusterId: resolvedPaId,
        publicAdjuster: resolvedPa,
        eventType: row.event_type,
        status: row.status,
        coordinationStage: row.coordination_stage,
        carrierSlotsDeadline: row.carrier_slots_deadline,
        finalDate: row.final_date,
      finalStartTime: row.final_start_time,
      finalEndTime: row.final_end_time,
      location: cleanAddress(row.location),
      lockboxCode: row.lockbox_code,
      gateCode: row.gate_code,
      accessInstructions: row.access_instructions,
      noticeSentAt: (() => {
        if (row.notice_sent_at) return row.notice_sent_at;
        const logs = row.logs || [];
        const calLog = logs.find((l: any) => 
          l.channel === 'email' && 
          (l.notes?.toLowerCase().includes('calendar') || l.notes?.toLowerCase().includes('.ics') || l.notes?.toLowerCase().includes('invitation'))
        );
        return calLog ? calLog.created_at : null;
      })(),
      notes: row.notes,
      openAvailabilityActor: (() => {
        const m = row.notes?.match(/\[OpenAvailability:\s*([a-zA-Z0-9_-]+)/);
        return m ? (m[1] as 'insured' | 'pa' | 'carrier') : null;
      })(),
      openAvailabilityNotes: (() => {
        const m = row.notes?.match(/\[OpenAvailability:\s*[a-zA-Z0-9_-]+\s*\|\s*([^\]]*)\]/);
        return m ? m[1].trim() : null;
      })(),
      coordinationSequence: (() => {
        const m = row.notes?.match(/\[CoordinationOrder:\s*([a-zA-Z0-9_, -]+)\]/i);
        if (m) {
          const parts = m[1].split(/->|,|\s+/).map((s: string) => s.trim().toLowerCase()).filter((s: string) => ['carrier', 'pa', 'insured'].includes(s));
          if (parts.length > 0) return parts as ('carrier' | 'pa' | 'insured')[];
        }
        const orig = row.notes?.match(/\[SlotsOriginator:\s*([a-zA-Z0-9_-]+)\]/)?.[1];
        if (orig === 'insured') return ['insured', 'pa', 'carrier'] as ('carrier' | 'pa' | 'insured')[];
        if (orig === 'pa') return ['pa', 'insured', 'carrier'] as ('carrier' | 'pa' | 'insured')[];
        return ['carrier', 'pa', 'insured'] as ('carrier' | 'pa' | 'insured')[];
      })(),
      slotsOriginator: (() => {
        const mOrder = row.notes?.match(/\[CoordinationOrder:\s*([a-zA-Z0-9_, -]+)\]/i);
        if (mOrder) {
          const parts = mOrder[1].split(/->|,|\s+/).map((s: string) => s.trim().toLowerCase()).filter((s: string) => ['carrier', 'pa', 'insured'].includes(s));
          if (parts.length > 0) return parts[0] as 'carrier' | 'insured' | 'pa';
        }
        const m = row.notes?.match(/\[SlotsOriginator:\s*([a-zA-Z0-9_-]+)\]/);
        return m ? (m[1] as 'carrier' | 'insured' | 'pa' | 'office') : 'carrier';
      })(),
      tarpRemovalCoordinated: Boolean(row.tarp_removal_coordinated),
      tarpRemovalCoordinatedAt: row.tarp_removal_coordinated_at,
      tarpRemovalNotes: row.tarp_removal_notes,
      timezone: detectPropertyTimezone(
        `${row.notes || ''} ${row.location || ''} ${row.claim?.property_address || ''} ${row.claim?.city || ''} ${row.claim?.zip_code || ''}`
      ),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      claim: row.claim ? {
        id: row.claim.id,
        carrier: row.claim.carrier,
        claimNumber: row.claim.claim_number,
        policyNumber: row.claim.policy_number,
        typeOfLoss: row.claim.type_of_loss,
        propertyAddress: row.claim.property_address,
        city: row.claim.city,
        state: row.claim.state,
        zipCode: row.claim.zip_code,
        status: row.claim.status,
        hasTarp: Boolean(row.claim.has_tarp),
        timezone: detectPropertyTimezone(
          `${row.claim.notes || ''} ${row.claim.property_address || ''} ${row.claim.city || ''} ${row.claim.zip_code || ''}`
        ),
        publicAdjusterId: row.claim.public_adjuster_id,
        publicAdjuster: row.claim.public_adjuster ? {
          id: row.claim.public_adjuster.id,
          name: row.claim.public_adjuster.name,
          phone: row.claim.public_adjuster.phone,
          email: row.claim.public_adjuster.email,
          role: row.claim.public_adjuster.role,
          generalAvailability: row.claim.public_adjuster.general_availability,
          colorCode: row.claim.public_adjuster.color_code,
          isActive: row.claim.public_adjuster.is_active,
        } : undefined,
        insured: row.claim.insured ? {
          id: row.claim.insured.id,
          name: row.claim.insured.name,
          phone: row.claim.insured.phone,
          email: row.claim.insured.email,
          generalAvailability: row.claim.insured.general_availability,
          notes: row.claim.insured.notes,
        } : undefined,
      } : undefined,
      slots: (row.slots || []).map((s: any) => {
        const proposedByMatch = s.rejection_reason?.match(/^\[By:\s*([a-zA-Z0-9_-]+)\]/);
        const proposedBy = proposedByMatch ? proposedByMatch[1] : undefined;
        const cleanRejectionReason = s.rejection_reason?.replace(/^\[By:\s*[a-zA-Z0-9_-]+\]\s*/, '') || s.rejection_reason;

        return {
          id: s.id,
          eventId: s.event_id,
          slotDate: s.slot_date,
          startTime: s.start_time,
          endTime: s.end_time,
          status: s.status,
          rejectionReason: cleanRejectionReason,
          proposedBy,
          deadlineAt: s.deadline_at,
        };
      }),
      participants: (row.participants || []).map((p: any) => ({
        id: p.id,
        eventId: p.event_id,
        participantType: p.participant_type,
        roleType: p.role_type,
        publicAdjusterId: p.public_adjuster_id,
        carrierRepId: p.carrier_rep_id,
        externalActorId: p.external_actor_id,
        insuredId: p.insured_id,
        customName: p.custom_name,
        customEmail: p.custom_email,
        customPhone: p.custom_phone,
        publicAdjuster: p.public_adjuster ? {
          id: p.public_adjuster.id,
          name: p.public_adjuster.name,
          phone: p.public_adjuster.phone,
          email: p.public_adjuster.email,
          role: p.public_adjuster.role,
          generalAvailability: p.public_adjuster.general_availability,
          colorCode: p.public_adjuster.color_code,
          isActive: p.public_adjuster.is_active,
        } : undefined,
        carrierRep: p.carrier_rep ? {
          id: p.carrier_rep.id,
          carrierName: p.carrier_rep.carrier_name,
          name: p.carrier_rep.name,
          typeOfRepresentative: p.carrier_rep.type_of_representative,
          phone: p.carrier_rep.phone,
          email: p.carrier_rep.email,
          company: p.carrier_rep.company,
        } : undefined,
        externalActor: p.external_actor ? {
          id: p.external_actor.id,
          name: p.external_actor.name,
          typeOfActor: p.external_actor.type_of_actor,
          company: p.external_actor.company,
          phone: p.external_actor.phone,
          email: p.external_actor.email,
        } : undefined,
        insured: p.insured ? {
          id: p.insured.id,
          name: p.insured.name,
          phone: p.insured.phone,
          email: p.insured.email,
          generalAvailability: p.insured.general_availability,
        } : undefined,
      })),
      logs: (row.logs || []).map((l: any) => ({
        id: l.id,
        eventId: l.event_id,
        contactTarget: l.contact_target,
        contactTargetName: l.contact_target_name,
        channel: l.channel,
        notes: l.notes,
        createdAt: l.created_at,
      })),
    };
  });
  },

  // 6. Actualizar Estado de Slot en el Embudo
  async updateSlotStatus(slotId: string, status: SlotStatus, rejectionReason?: string) {
    if (!isSupabaseConfigured) return;
    const { error } = await supabase
      .from('event_slots')
      .update({ status, rejection_reason: rejectionReason || null })
      .eq('id', slotId);
    if (error) throw error;
  },

  // 6.01 Actualizar Fecha y Horas de un Slot individual sin alterar la etapa
  async updateSlot(
    slotId: string,
    data: {
      slotDate?: string;
      startTime?: string;
      endTime?: string;
    }
  ) {
    if (!isSupabaseConfigured) return;
    const payload: any = {};
    if (data.slotDate !== undefined) payload.slot_date = data.slotDate;
    if (data.startTime !== undefined) {
      payload.start_time = data.startTime.length === 5 ? `${data.startTime}:00` : data.startTime;
    }
    if (data.endTime !== undefined) {
      payload.end_time = data.endTime.length === 5 ? `${data.endTime}:00` : data.endTime;
    }

    const { data: updated, error } = await supabase
      .from('event_slots')
      .update(payload)
      .eq('id', slotId)
      .select()
      .single();

    if (error) throw error;
    return updated;
  },

  // 6.0 Confirmar Cita Directamente (Fast-Track / Cierre Inmediato sin Funnel)
  async directConfirmEvent(
    eventId: string,
    details: {
      finalDate: string;
      finalStartTime: string;
      finalEndTime: string;
      sendCalendarInvite?: boolean;
      confirmedByActor?: string;
      notes?: string;
    }
  ) {
    if (!isSupabaseConfigured) return;

    // 1. Actualizar el evento directamente a '4_confirmed' y 'scheduled'
    const { error: eventErr } = await supabase
      .from('events')
      .update({
        coordination_stage: '4_confirmed',
        status: 'scheduled',
        final_date: details.finalDate,
        final_start_time: details.finalStartTime,
        final_end_time: details.finalEndTime,
        updated_at: new Date().toISOString(),
      })
      .eq('id', eventId);
    if (eventErr) throw eventErr;

    // 2. Marcar slots existentes si hubiese
    const { data: existingSlots } = await supabase
      .from('event_slots')
      .select('id, slot_date, start_time')
      .eq('event_id', eventId);

    if (existingSlots && existingSlots.length > 0) {
      const matchingSlot = existingSlots.find(
        (s) => s.slot_date === details.finalDate && s.start_time.slice(0, 5) === details.finalStartTime.slice(0, 5)
      );
      if (matchingSlot) {
        await supabase.from('event_slots').update({ status: 'insured_chosen' }).eq('id', matchingSlot.id);
        await supabase.from('event_slots').update({ status: 'discarded' }).eq('event_id', eventId).neq('id', matchingSlot.id);
      } else {
        // Discard existing tentative proposals so they don't linger on the calendar
        await supabase.from('event_slots').update({ status: 'discarded' }).eq('event_id', eventId);
      }
    }

    // 3. Record in audit log
    const { data: currentEvent } = await supabase
      .from('events')
      .select('coordination_stage, final_date, final_start_time, final_end_time')
      .eq('id', eventId)
      .single();

    const isReschedule = currentEvent?.coordination_stage === '4_confirmed';
    const logNote = isReschedule
      ? `🕒 Inspection schedule updated to: ${details.finalDate} (${details.finalStartTime.slice(0, 5)} - ${details.finalEndTime.slice(0, 5)}). Previous: ${currentEvent?.final_date || 'N/A'} (${currentEvent?.final_start_time?.slice(0, 5) || 'N/A'} - ${currentEvent?.final_end_time?.slice(0, 5) || 'N/A'}).${details.notes ? ` Notes: ${details.notes}` : ''}`
      : `⚡ Appointment confirmed and locked: ${details.finalDate} (${details.finalStartTime.slice(0, 5)} - ${details.finalEndTime.slice(0, 5)}). Fast-Track / Direct Confirmation.${details.notes ? ` Notes: ${details.notes}` : ''}`;

    await supabase.from('coordination_logs').insert({
      event_id: eventId,
      contact_target: 'internal',
      contact_target_name: details.confirmedByActor || 'Coordinator',
      channel: 'other',
      notes: logNote,
    });

    // Automatic email sending is strictly disabled across all direct scheduling flows.
    // Calendar invitations (.ics) MUST be sent manually by the user via EmailPreviewModal.
  },

  // 6.0b Registrar Disponibilidad Total / Abierta ("Puede Cualquier Día")
  async recordOpenAvailability(
    eventId: string,
    actor: 'insured' | 'pa' | 'carrier',
    actorName: string,
    customNotes?: string,
    targetStage?: CoordinationStage
  ) {
    if (!isSupabaseConfigured) return;

    const { data: currentEvent } = await supabase
      .from('events')
      .select('notes, coordination_stage')
      .eq('id', eventId)
      .single();

    const cleanExisting = (currentEvent?.notes || '').replace(/\[OpenAvailability:[^\]]*\]/g, '').trim();
    const tag = `[OpenAvailability: ${actor}${customNotes ? ` | ${customNotes}` : ''}]`;
    const updatedNotes = cleanExisting ? `${cleanExisting}\n${tag}` : tag;

    // Determinar siguiente etapa lógica si no se especifica:
    const nextStage = targetStage || (actor === 'insured' ? '1_awaiting_carrier_slots' : '3_insured_selection');

    await supabase
      .from('events')
      .update({
        notes: updatedNotes,
        coordination_stage: nextStage,
        updated_at: new Date().toISOString(),
      })
      .eq('id', eventId);

    // Record in audit log
    await supabase.from('coordination_logs').insert({
      event_id: eventId,
      contact_target: actor === 'carrier' ? 'carrier_rep' : actor,
      contact_target_name: actorName,
      channel: 'call_answered',
      notes: `🟢 ${actorName} indicated Open Availability ("Any day"). ${customNotes ? `Details: ${customNotes}. ` : ''}The appointment can be confirmed directly once the other party agrees on date and time.`,
    });
  },

  // 5.3 Configurar quién debe proponer las fechas iniciales (PA, Carrier o Cliente)
  async setEventSlotsOriginator(
    eventId: string,
    originator: 'carrier' | 'pa' | 'insured',
    actorName?: string
  ) {
    if (!isSupabaseConfigured) return;

    const { data: currentEvent } = await supabase
      .from('events')
      .select('notes')
      .eq('id', eventId)
      .single();

    const cleanExisting = (currentEvent?.notes || '').replace(/\[SlotsOriginator:[^\]]*\]/g, '').trim();
    const tag = `[SlotsOriginator: ${originator}]`;
    const updatedNotes = cleanExisting ? `${cleanExisting}\n${tag}` : tag;

    await supabase
      .from('events')
      .update({
        notes: updatedNotes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', eventId);

    const labels: Record<string, string> = {
      pa: 'the Public Adjuster (PA)',
      carrier: 'the Insurance Carrier',
      insured: 'the Client (Insured)',
    };

    await supabase.from('coordination_logs').insert({
      event_id: eventId,
      contact_target: originator === 'carrier' ? 'carrier_rep' : originator,
      contact_target_name: actorName || originator,
      channel: 'internal',
      notes: `Configured ${labels[originator] || originator} as the party responsible for offering initial dates.`,
    });
  },

  // 5.4 Configurar el orden completo de coordinación de fechas (ej: Cliente -> PA -> Carrier)
  async setEventCoordinationOrder(
    eventId: string,
    sequence: ('carrier' | 'pa' | 'insured')[],
    actorName?: string
  ) {
    if (!isSupabaseConfigured || !sequence || sequence.length === 0) return;

    const { data: currentEvent } = await supabase
      .from('events')
      .select('notes')
      .eq('id', eventId)
      .single();

    const cleanExisting = (currentEvent?.notes || '')
      .replace(/\[CoordinationOrder:[^\]]*\]/g, '')
      .replace(/\[SlotsOriginator:[^\]]*\]/g, '')
      .trim();

    const orderTag = `[CoordinationOrder: ${sequence.join(' -> ')}]`;
    const origTag = `[SlotsOriginator: ${sequence[0]}]`;
    const updatedNotes = cleanExisting ? `${cleanExisting}\n${orderTag}\n${origTag}` : `${orderTag}\n${origTag}`;

    await supabase
      .from('events')
      .update({
        notes: updatedNotes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', eventId);

    const labels: Record<string, string> = {
      pa: 'PA',
      carrier: 'Carrier',
      insured: 'Client',
    };
    const seqStr = sequence.map(s => labels[s] || s).join(' ➔ ');

    await supabase.from('coordination_logs').insert({
      event_id: eventId,
      contact_target: 'internal',
      contact_target_name: actorName || 'Coordinator',
      channel: 'internal',
      notes: `Updated date coordination sequence order: ${seqStr}`,
    });
  },

  // 5.5 Saltar revisión (Etapa 2) cuando dos partes ya están de acuerdo y pasar directo a selección final (Etapa 3)
  async skipToFinalSelection(eventId: string, actorName?: string) {
    if (!isSupabaseConfigured) return;

    // Actualizar todos los slots existentes a 'pa_accepted' para que estén disponibles para el cliente / parte final
    await supabase
      .from('event_slots')
      .update({ status: 'pa_accepted' })
      .eq('event_id', eventId);

    await supabase
      .from('events')
      .update({
        coordination_stage: '3_insured_selection',
        updated_at: new Date().toISOString(),
      })
      .eq('id', eventId);

    await supabase.from('coordination_logs').insert({
      event_id: eventId,
      contact_target: 'internal',
      contact_target_name: actorName || 'Coordinator',
      channel: 'internal',
      notes: `⚡ Paso 2 saltado: Fechas acordadas entre partes y enviadas directamente a selección final (Etapa 3).`,
    });
  },

  async setEventTimezone(
    eventId: string,
    timezone: 'CT' | 'ET',
    actorName?: string
  ) {
    if (!isSupabaseConfigured) return;

    const { data: currentEvent } = await supabase
      .from('events')
      .select('notes')
      .eq('id', eventId)
      .single();

    const cleanExisting = (currentEvent?.notes || '').replace(/\[Timezone:[^\]]*\]/g, '').trim();
    const tag = `[Timezone: ${timezone}]`;
    const updatedNotes = cleanExisting ? `${cleanExisting}\n${tag}` : tag;

    await supabase
      .from('events')
      .update({
        notes: updatedNotes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', eventId);

    const tzLabel = timezone === 'CT' ? 'Central Time (Pensacola / Panhandle)' : 'Eastern Time (Miami / Rest of FL)';

    await supabase.from('coordination_logs').insert({
      event_id: eventId,
      contact_target: 'office',
      contact_target_name: actorName || 'Coordinator',
      channel: 'internal',
      notes: `Property timezone adjusted to ${tzLabel}.`,
    });
  },

  // 6.1 Registrar fechas propuestas (por Carrier, Cliente o PA) de forma 100% flexible
  async recordCarrierSlots(
    eventId: string, 
    slots: Array<{ slotDate: string; startTime: string; endTime: string }>,
    options?: {
      proposedBy?: 'carrier' | 'insured' | 'pa' | 'office';
      targetStage?: CoordinationStage;
      directConfirmSingleSlot?: boolean;
      notes?: string;
    }
  ) {
    if (!isSupabaseConfigured) return;

    const proposedBy = options?.proposedBy || 'carrier';

    // Si se indicó confirmar directamente y solo hay 1 slot
    if (options?.directConfirmSingleSlot && slots.length === 1) {
      await this.directConfirmEvent(eventId, {
        finalDate: slots[0].slotDate,
        finalStartTime: slots[0].startTime,
        finalEndTime: slots[0].endTime,
        confirmedByActor: proposedBy,
        notes: options?.notes,
      });
      return;
    }

    // 1. Eliminar slots previos si existieran
    await supabase.from('event_slots').delete().eq('event_id', eventId);
    
    // 3. Determinar siguiente etapa lógica según quién propuso las fechas o si se salta paso
    let nextStage: CoordinationStage = options?.targetStage || '2_pa_review';
    if (!options?.targetStage) {
      if (proposedBy === 'insured') {
        nextStage = '2_pa_review'; // PA revisa las fechas del cliente o pasa a Carrier
      } else if (proposedBy === 'pa') {
        nextStage = '3_insured_selection'; // PA dio opciones -> van al cliente
      } else {
        nextStage = '2_pa_review'; // Carrier dio opciones -> van a PA
      }
    }

    // 2. Insertar los nuevos slots propuestos. Si la etapa destino es directamente la 3 (elección final / saltar paso),
    // se marcan como 'pa_accepted' para que estén inmediatamente disponibles para que el cliente elija.
    const slotStatus = nextStage === '3_insured_selection' ? 'pa_accepted' : 'proposed';
    const insertData = slots.map((s) => ({
      event_id: eventId,
      slot_date: s.slotDate,
      start_time: s.startTime,
      end_time: s.endTime,
      status: slotStatus as any,
      rejection_reason: `[By: ${proposedBy}]`,
    }));
    const { error: insertErr } = await supabase.from('event_slots').insert(insertData);
    if (insertErr) throw insertErr;

    const { error: stageErr } = await supabase
      .from('events')
      .update({ 
        coordination_stage: nextStage,
        updated_at: new Date().toISOString()
      })
      .eq('id', eventId);
    if (stageErr) throw stageErr;

    // 4. Record in audit log
    const authorLabels: Record<string, string> = {
      carrier: 'Carrier / Adjuster',
      insured: 'Client / Insured',
      pa: 'Public Adjuster',
      office: 'Office Coordination',
    };
    const authorName = authorLabels[proposedBy] || proposedBy;
    const dateSummary = slots.map((s, idx) => `Opt #${idx + 1}: ${s.slotDate} (${s.startTime.slice(0, 5)}-${s.endTime.slice(0, 5)})`).join(', ');

    await supabase.from('coordination_logs').insert({
      event_id: eventId,
      contact_target: proposedBy === 'carrier' ? 'carrier_rep' : proposedBy === 'insured' ? 'insured' : 'pa',
      contact_target_name: authorName,
      channel: 'email',
      notes: `📅 ${authorName} proposed ${slots.length} date option(s): ${dateSummary}.${options?.notes ? ` Notes: ${options.notes}` : ''}`
    });

    // Note: Automatic email sending disabled. Manual review popup required.
  },

  // Alias semántico para mayor claridad en el código
  async recordEventSlots(
    eventId: string, 
    slots: Array<{ slotDate: string; startTime: string; endTime: string }>,
    options?: {
      proposedBy?: 'carrier' | 'insured' | 'pa' | 'office';
      targetStage?: CoordinationStage;
      directConfirmSingleSlot?: boolean;
      notes?: string;
    }
  ) {
    return this.recordCarrierSlots(eventId, slots, options);
  },

  // 6.2 PA escoge 2 de las fechas propuestas y avanza a Etapa 3: Insured Selection
  async paSelectSlots(
    eventId: string,
    acceptedSlotIds: string[],
    allSlotIds: string[]
  ) {
    if (!isSupabaseConfigured) return;
    // Marcar aceptados
    const { error: acceptErr } = await supabase
      .from('event_slots')
      .update({ status: 'pa_accepted' })
      .in('id', acceptedSlotIds);
    if (acceptErr) throw acceptErr;

    // Marcar rechazados los que no se escogieron
    const rejectedSlotIds = allSlotIds.filter((id) => !acceptedSlotIds.includes(id));
    if (rejectedSlotIds.length > 0) {
      const { error: rejectErr } = await supabase
        .from('event_slots')
        .update({ status: 'pa_rejected' })
        .in('id', rejectedSlotIds);
      if (rejectErr) throw rejectErr;
    }

    // Avanzar evento a Etapa 3: Insured Selection
    const { error: stageErr } = await supabase
      .from('events')
      .update({ 
        coordination_stage: '3_insured_selection',
        updated_at: new Date().toISOString()
      })
      .eq('id', eventId);
    if (stageErr) throw stageErr;

    // Registrar en la bitácora de auditoría
    await supabase.from('coordination_logs').insert({
      event_id: eventId,
      contact_target: 'pa',
      contact_target_name: 'Public Adjuster',
      channel: 'call_answered',
      notes: `⚖️ PA reviewed and approved 2 options for the client. Advanced to Stage 3 (Client Choice).`
    });

    // Note: Automatic email sending disabled. Manual review popup required.
  },

  // Enviar / Reenviar correo con las opciones al Public Adjuster (Etapa 2)
  async notifyPaSlots(eventId: string) {
    if (!isSupabaseConfigured) return;
    const { data, error } = await supabase.functions.invoke('notify-pa-slots', {
      body: { eventId }
    });
    if (error) {
      const detail = await parseEdgeFunctionError(error);
      throw new Error(detail);
    }
    if (data && data.success === false) {
      throw new Error(data.message || 'No se pudo enviar el correo al Public Adjuster.');
    }
    return data;
  },

  // Enviar / Reenviar correo con las opciones al cliente asegurado
  async notifyInsuredSlots(eventId: string) {
    if (!isSupabaseConfigured) return;
    const { data, error } = await supabase.functions.invoke('notify-insured-slots', {
      body: { eventId }
    });
    if (error) {
      const detail = await parseEdgeFunctionError(error);
      throw new Error(detail);
    }
    if (data && data.success === false) {
      throw new Error(data.message || 'No se pudo enviar el correo al asegurado.');
    }
    return data;
  },

  // 6.3 Insured escoge 1 fecha y se bloquea la cita definitiva en Etapa 4: Confirmed
  async insuredConfirmSlot(
    eventId: string,
    chosenSlotId: string,
    finalDetails: { date: string; startTime: string; endTime: string }
  ) {
    if (!isSupabaseConfigured) return;
    // Marcar el slot ganador
    const { error: chooseErr } = await supabase
      .from('event_slots')
      .update({ status: 'insured_chosen' })
      .eq('id', chosenSlotId);
    if (chooseErr) throw chooseErr;

    // Marcar los demás como discarded
    await supabase
      .from('event_slots')
      .update({ status: 'discarded' })
      .eq('event_id', eventId)
      .neq('id', chosenSlotId);

    // Confirmar y fijar la cita definitiva en el evento
    const { error: stageErr } = await supabase
      .from('events')
      .update({
        coordination_stage: '4_confirmed',
        status: 'scheduled',
        final_date: finalDetails.date,
        final_start_time: finalDetails.startTime,
        final_end_time: finalDetails.endTime,
        updated_at: new Date().toISOString()
      })
      .eq('id', eventId);
    if (stageErr) throw stageErr;

    // Registrar en la bitácora de auditoría
    await supabase.from('coordination_logs').insert({
      event_id: eventId,
      contact_target: 'insured',
      contact_target_name: 'Insured / Client',
      channel: 'whatsapp',
      notes: `✓ Client selected appointment date: ${finalDetails.date} (${finalDetails.startTime.slice(0, 5)} - ${finalDetails.endTime.slice(0, 5)}). Inspection locked & scheduled.`
    });

    // Note: Automatic email sending disabled. Manual review popup required.
  },

  // 6.3b Enviar manualmente invitaciones / actualización de calendario (.ics) a todos los participantes
  async sendCalendarInvites(eventId: string, options?: { isUpdate?: boolean }) {
    if (!isSupabaseConfigured) return;
    const { data, error } = await supabase.functions.invoke('send-calendar-invite', {
      body: { eventId, isUpdate: options?.isUpdate }
    });
    if (error) {
      const detail = await parseEdgeFunctionError(error);
      throw new Error(detail);
    }
    if (data && data.success === false) {
      throw new Error(data.warning || data.message || 'No se pudieron enviar las invitaciones de calendario.');
    }

    // Registrar en auditoría
    const recipientsSummary = Array.isArray(data?.sentTo) && data.sentTo.length > 0 
      ? ` Recipientes: ${data.sentTo.join(', ')}.`
      : '';
    await supabase.from('coordination_logs').insert({
      event_id: eventId,
      contact_target: 'internal',
      contact_target_name: 'Coordinator',
      channel: 'email',
      notes: `📧 Calendar invitations (.ics) sent manually to all participants.${recipientsSummary}`
    });

    await supabase
      .from('events')
      .update({
        notice_sent_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', eventId);

    return data;
  },

  // 6.3c Regresar de Etapa 4 (Confirmed) a Etapa 3 (Insured Selection) para que el cliente elija otra fecha
  async returnToInsuredSelection(eventId: string) {
    if (!isSupabaseConfigured) return;

    // 1. Obtener detalles previos
    const { data: event } = await supabase
      .from('events')
      .select('final_date, final_start_time, final_end_time, slots:event_slots(*)')
      .eq('id', eventId)
      .single();

    const prevDate = event?.final_date;
    const prevStart = event?.final_start_time;
    const prevEnd = event?.final_end_time;

    // 2. Actualizar evento a Etapa 3 y limpiar cita final fijada
    const { error: eventErr } = await supabase
      .from('events')
      .update({
        coordination_stage: '3_insured_selection',
        status: 'coordinating',
        final_date: null,
        final_start_time: null,
        final_end_time: null,
        updated_at: new Date().toISOString()
      })
      .eq('id', eventId);
    if (eventErr) throw eventErr;

    // 3. Reactivar los slots de la selección (el elegido y los descartados)
    // Aquellos que fueron rechazados por el PA ('pa_rejected') se mantienen rechazados si existían
    const rawSlots = event?.slots || [];
    const slotsToReactivate = rawSlots.filter(
      (s: any) => s.status === 'insured_chosen' || (s.status === 'discarded' && s.rejection_reason !== '[By: pa]')
    );

    if (slotsToReactivate.length > 0) {
      const ids = slotsToReactivate.map((s: any) => s.id);
      await supabase
        .from('event_slots')
        .update({ status: 'pa_accepted' })
        .in('id', ids);
    } else {
      await supabase
        .from('event_slots')
        .update({ status: 'pa_accepted' })
        .eq('event_id', eventId)
        .in('status', ['insured_chosen', 'discarded']);
    }

    // 4. Registrar en la bitácora
    const scheduleInfo = prevDate ? ` (Cita anterior liberada: ${prevDate} ${prevStart?.slice(0, 5) || ''} - ${prevEnd?.slice(0, 5) || ''}).` : '';
    await supabase.from('coordination_logs').insert({
      event_id: eventId,
      contact_target: 'insured',
      contact_target_name: 'Insured / Client',
      channel: 'other',
      notes: `↩️ Event returned 1 step back to Stage 3 (Insured Selection). Client requested to choose another available date option.${scheduleInfo}`
    });

    return true;
  },

  // 6.3d Regresar de Etapa 3 (Insured Selection) a Etapa 2 (PA Review) para que el PA vuelva a evaluar opciones
  async returnToPaReview(eventId: string) {
    if (!isSupabaseConfigured) return;

    // 1. Actualizar evento a Etapa 2
    const { error: eventErr } = await supabase
      .from('events')
      .update({
        coordination_stage: '2_pa_review',
        status: 'coordinating',
        updated_at: new Date().toISOString()
      })
      .eq('id', eventId);
    if (eventErr) throw eventErr;

    // 2. Regresar todos los slots a 'proposed'
    await supabase
      .from('event_slots')
      .update({ status: 'proposed' })
      .eq('event_id', eventId);

    // 3. Bitácora
    await supabase.from('coordination_logs').insert({
      event_id: eventId,
      contact_target: 'pa',
      contact_target_name: 'Public Adjuster',
      channel: 'other',
      notes: `↩️ Event returned 1 step back to Stage 2 (PA Review). PA can re-select or adjust date options for the client.`
    });

    return true;
  },

  // 6.4 Resetear / Cancelar el Flujo de Coordinación y regresar a Etapa 1
  async resetCoordinationEvent(
    eventId: string,
    options?: {
      cancelledBy?: string;
      cancellationReason?: string;
      sendCancellationNotice?: boolean;
    }
  ) {
    if (!isSupabaseConfigured) return;

    // 0. Obtener detalles previos del evento para la notificación (fecha anterior, etc.)
    const { data: previousEvent } = await supabase
      .from('events')
      .select('final_date, final_start_time, final_end_time, coordination_stage')
      .eq('id', eventId)
      .single();

    const previousDate = previousEvent?.final_date;
    const previousStartTime = previousEvent?.final_start_time;
    const previousEndTime = previousEvent?.final_end_time;

    // 1. Resetear el evento a la etapa 1 y estado 'in_coordination'
    const { error: eventErr } = await supabase
      .from('events')
      .update({
        coordination_stage: '1_awaiting_carrier_slots',
        status: 'in_coordination',
        final_date: null,
        final_start_time: null,
        final_end_time: null,
        updated_at: new Date().toISOString()
      })
      .eq('id', eventId);
    if (eventErr) throw eventErr;

    // 2. Eliminar slots previos para permitir registrar 3 nuevas fechas
    const { error: slotsErr } = await supabase
      .from('event_slots')
      .delete()
      .eq('event_id', eventId);
    if (slotsErr) throw slotsErr;

    // 3. Registrar en la bitácora la cancelación y motivo (si se especificó)
    const cancelledBy = options?.cancelledBy || 'General';
    const reason = options?.cancellationReason?.trim();
    const logNotes = [
      '🔄 Coordination flow reset back to Stage 1 (Awaiting Carrier Dates).',
      options?.cancelledBy ? `Cancelled by: ${options.cancelledBy}.` : '',
      reason ? `Reason: ${reason}` : 'No reason provided.'
    ].filter(Boolean).join(' ');

    await supabase
      .from('coordination_logs')
      .insert({
        event_id: eventId,
        contact_target: 'internal',
        contact_target_name: cancelledBy,
        channel: 'system_reset',
        notes: logNotes
      });

    // Automatic email sending disabled. Manual review required.
    if (options?.sendCancellationNotice === true) {
      supabase.functions.invoke('send-cancellation-notice', {
        body: {
          eventId,
          cancelledBy,
          cancellationReason: reason,
          previousDate,
          previousStartTime,
          previousEndTime
        }
      }).catch(err => console.error("Error triggering send-cancellation-notice edge function:", err));
    }
  },

  // 7. Avanzar Etapa del Evento o Confirmar
  async updateEventStage(
    eventId: string, 
    stage: CoordinationStage, 
    finalDetails?: { date: string; startTime: string; endTime: string },
    options?: { reason?: string; sendCalendarInvite?: boolean; operatorName?: string }
  ) {
    if (!isSupabaseConfigured) return;
    const updatePayload: any = {
      coordination_stage: stage,
      updated_at: new Date().toISOString(),
    };
    if (stage === '4_confirmed') {
      updatePayload.status = 'scheduled';
      if (finalDetails) {
        updatePayload.final_date = finalDetails.date;
        updatePayload.final_start_time = finalDetails.startTime;
        updatePayload.final_end_time = finalDetails.endTime;
      }
    }
    const { error } = await supabase
      .from('events')
      .update(updatePayload)
      .eq('id', eventId);
    if (error) throw error;

    // Record stage transition in audit log
    const stageTitles: Record<CoordinationStage, string> = {
      '1_awaiting_carrier_slots': '1. Initial Dates Offered',
      '2_pa_review': '2. Options Review & Filter',
      '3_insured_selection': '3. Final Selection',
      '4_confirmed': '4. Confirmed',
    };
    await supabase.from('coordination_logs').insert({
      event_id: eventId,
      contact_target: 'internal',
      contact_target_name: options?.operatorName || 'Coordinator',
      channel: 'other',
      notes: `🔄 Stage updated to "${stageTitles[stage] || stage}".${options?.reason ? ` Reason: ${options.reason}` : ''}`,
    });
  },

  // 8. Agregar Registro a la Bitácora de Contacto
  async addCoordinationLog(log: Omit<CoordinationLog, 'id' | 'createdAt'>) {
    if (!isSupabaseConfigured) return;
    const { data, error } = await supabase
      .from('coordination_logs')
      .insert({
        event_id: log.eventId,
        contact_target: log.contactTarget,
        contact_target_name: log.contactTargetName,
        channel: log.channel,
        notes: log.notes,
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // 9. Crear Insured (Cliente Asegurado)
  async createInsured(insured: { name: string; phone?: string; email?: string; generalAvailability?: string; notes?: string }) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { data, error } = await supabase
      .from('insureds')
      .insert({
        name: insured.name,
        phone: insured.phone,
        email: insured.email,
        general_availability: insured.generalAvailability,
        notes: insured.notes,
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // 10. Crear Public Adjuster
  async createPublicAdjuster(pa: { name: string; phone?: string; email?: string; role?: string; generalAvailability?: string; colorCode?: string }) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const cleanName = pa.name.trim();
    const cleanPhone = pa.phone?.trim() || null;
    const cleanEmail = pa.email?.trim() || null;
    const cleanAvailability = pa.generalAvailability?.trim() || null;

    const { data, error } = await supabase
      .from('public_adjusters')
      .insert({
        name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        role: pa.role || 'adjuster',
        general_availability: cleanAvailability,
        color_code: pa.colorCode || '#0284c7',
        is_active: true,
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // 11. Crear Carrier Representative
  async createCarrierRep(rep: { carrierName: string; name: string; typeOfRepresentative?: string; phone?: string; email?: string; company?: string; notes?: string }) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { data, error } = await supabase
      .from('carrier_representatives')
      .insert({
        carrier_name: rep.carrierName,
        name: rep.name,
        type_of_representative: rep.typeOfRepresentative || 'Field Adjuster',
        phone: rep.phone,
        email: rep.email,
        company: rep.company,
        notes: rep.notes,
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // 12. Crear External Actor
  async createExternalActor(actor: { name: string; typeOfActor?: string; company?: string; phone?: string; email?: string; generalAvailability?: string; notes?: string }) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { data, error } = await supabase
      .from('external_actors')
      .insert({
        name: actor.name,
        type_of_actor: actor.typeOfActor || 'Appraiser',
        company: actor.company,
        phone: actor.phone,
        email: actor.email,
        general_availability: actor.generalAvailability,
        notes: actor.notes,
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // 12.1 Actualizar Insured
  async updateInsured(id: string, data: { name: string; phone?: string; email?: string; generalAvailability?: string; notes?: string }) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { data: updated, error } = await supabase
      .from('insureds')
      .update({
        name: data.name,
        phone: data.phone || null,
        email: data.email || null,
        general_availability: data.generalAvailability || null,
        notes: data.notes || null,
      })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return updated;
  },

  // 12.2 Eliminar Insured
  async deleteInsured(id: string) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { error } = await supabase.from('insureds').delete().eq('id', id);
    if (error) throw error;
  },

  // 12.3 Actualizar Public Adjuster
  async updatePublicAdjuster(id: string, data: { name: string; phone?: string; email?: string; role?: string; generalAvailability?: string; colorCode?: string; isActive?: boolean }) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { data: updated, error } = await supabase
      .from('public_adjusters')
      .update({
        name: data.name,
        phone: data.phone || null,
        email: data.email || null,
        role: data.role || 'adjuster',
        general_availability: data.generalAvailability || null,
        color_code: data.colorCode || '#0284c7',
        is_active: data.isActive ?? true,
      })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return updated;
  },

  // 12.4 Eliminar Public Adjuster
  async deletePublicAdjuster(id: string) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    // First unlink from any claims and events
    await supabase.from('claims').update({ public_adjuster_id: null }).eq('public_adjuster_id', id);
    await supabase.from('events').update({ public_adjuster_id: null }).eq('public_adjuster_id', id);
    const { error } = await supabase.from('public_adjusters').delete().eq('id', id);
    if (error) throw error;
  },

  // 12.4b Unificar / Fusionar PA duplicado hacia un PA principal (reasigna claims, eventos, participantes y ausencias)
  async mergePublicAdjusters(sourcePaId: string, targetPaId: string): Promise<{
    claimsMoved: number;
    eventsMoved: number;
    participantsMoved: number;
    unavailabilitiesMoved: number;
  }> {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    if (!sourcePaId || !targetPaId) throw new Error('Source and target Public Adjuster IDs are required');
    if (sourcePaId === targetPaId) throw new Error('Cannot merge a Public Adjuster into itself');

    // 1. Reassign claims
    const { data: movedClaims, error: claimsErr } = await supabase
      .from('claims')
      .update({ public_adjuster_id: targetPaId })
      .eq('public_adjuster_id', sourcePaId)
      .select('id');
    if (claimsErr) throw claimsErr;

    // 2. Reassign events.public_adjuster_id
    let eventsMoved = 0;
    const { data: movedEvents, error: eventsErr } = await supabase
      .from('events')
      .update({ public_adjuster_id: targetPaId })
      .eq('public_adjuster_id', sourcePaId)
      .select('id');
    if (eventsErr && !eventsErr.message?.includes('column')) {
      throw eventsErr;
    }
    eventsMoved = movedEvents?.length || 0;

    // 3. Reassign event_participants (avoid creating duplicate participant entries on the same event & role)
    let participantsMoved = 0;
    const { data: sourceParts, error: srcPartsErr } = await supabase
      .from('event_participants')
      .select('id, event_id, role_type')
      .eq('public_adjuster_id', sourcePaId);
    if (srcPartsErr) throw srcPartsErr;

    if (sourceParts && sourceParts.length > 0) {
      const eventIds = Array.from(new Set(sourceParts.map((p: any) => p.event_id)));
      const { data: targetParts } = await supabase
        .from('event_participants')
        .select('event_id, role_type')
        .eq('public_adjuster_id', targetPaId)
        .in('event_id', eventIds);

      const existingTargetKeys = new Set(
        (targetParts || []).map((p: any) => `${p.event_id}__${p.role_type || 'actor'}`)
      );

      for (const part of sourceParts) {
        const key = `${part.event_id}__${part.role_type || 'actor'}`;
        if (existingTargetKeys.has(key)) {
          await supabase.from('event_participants').delete().eq('id', part.id);
        } else {
          await supabase
            .from('event_participants')
            .update({ public_adjuster_id: targetPaId })
            .eq('id', part.id);
          existingTargetKeys.add(key);
          participantsMoved++;
        }
      }
    }

    // 4. Reassign pa_unavailabilities
    let unavailabilitiesMoved = 0;
    const { data: movedAbsences, error: absErr } = await supabase
      .from('pa_unavailabilities')
      .update({ public_adjuster_id: targetPaId })
      .eq('public_adjuster_id', sourcePaId)
      .select('id');
    if (!absErr) {
      unavailabilitiesMoved = movedAbsences?.length || 0;
    }

    // 5. Delete the duplicate PA record
    const { error: delErr } = await supabase
      .from('public_adjusters')
      .delete()
      .eq('id', sourcePaId);
    if (delErr) throw delErr;

    return {
      claimsMoved: movedClaims?.length || 0,
      eventsMoved,
      participantsMoved,
      unavailabilitiesMoved,
    };
  },

  // 12.5 Desvincular PA de un Claim
  async unlinkPaFromClaim(claimId: string) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { error } = await supabase.from('claims').update({ public_adjuster_id: null }).eq('id', claimId);
    if (error) throw error;
  },

  // 12.6 Actualizar Carrier Representative
  async updateCarrierRep(id: string, data: { name: string; carrierName?: string; typeOfRepresentative?: string; phone?: string; email?: string; company?: string; notes?: string }) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { data: updated, error } = await supabase
      .from('carrier_representatives')
      .update({
        name: data.name,
        carrier_name: data.carrierName,
        type_of_representative: data.typeOfRepresentative || 'Field Adjuster',
        phone: data.phone || null,
        email: data.email || null,
        company: data.company || null,
        notes: data.notes || null,
      })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return updated;
  },

  // 12.7 Eliminar Carrier Representative
  async deleteCarrierRep(id: string) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    await supabase.from('claim_carrier_representatives').delete().eq('carrier_rep_id', id);
    const { error } = await supabase.from('carrier_representatives').delete().eq('id', id);
    if (error) throw error;
  },

  // 12.8 Desvincular Carrier Representative de un Claim
  async unlinkCarrierRepFromClaim(claimId: string, carrierRepId: string) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { error } = await supabase
      .from('claim_carrier_representatives')
      .delete()
      .match({ claim_id: claimId, carrier_rep_id: carrierRepId });
    if (error) throw error;
  },

  // 12.9 Actualizar External Actor
  async updateExternalActor(id: string, data: { name: string; typeOfActor?: string; company?: string; phone?: string; email?: string; generalAvailability?: string; notes?: string }) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { data: updated, error } = await supabase
      .from('external_actors')
      .update({
        name: data.name,
        type_of_actor: data.typeOfActor || 'Appraiser',
        company: data.company || null,
        phone: data.phone || null,
        email: data.email || null,
        general_availability: data.generalAvailability || null,
        notes: data.notes || null,
      })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return updated;
  },

  // 12.10 Eliminar External Actor
  async deleteExternalActor(id: string) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    await supabase.from('claim_external_actors').delete().eq('external_actor_id', id);
    const { error } = await supabase.from('external_actors').delete().eq('id', id);
    if (error) throw error;
  },

  // 12.11 Desvincular External Actor de un Claim
  async unlinkExternalActorFromClaim(claimId: string, externalActorId: string) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { error } = await supabase
      .from('claim_external_actors')
      .delete()
      .match({ claim_id: claimId, external_actor_id: externalActorId });
    if (error) throw error;
  },

  // 12.12 Vincular Carrier Rep a un Claim
  async linkCarrierRepToClaim(claimId: string, carrierRepId: string, role = 'Field Adjuster') {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { error } = await supabase.from('claim_carrier_representatives').insert({
      claim_id: claimId,
      carrier_rep_id: carrierRepId,
      role_in_claim: role,
      is_primary: true,
    });
    if (error) throw error;
  },

  // 12.13 Vincular External Actor a un Claim
  async linkExternalActorToClaim(claimId: string, externalActorId: string, role = 'Appraiser') {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { error } = await supabase.from('claim_external_actors').insert({
      claim_id: claimId,
      external_actor_id: externalActorId,
      role_in_claim: role,
    });
    if (error) throw error;
  },

  // 12.14 Vincular PA a un Claim
  async linkPaToClaim(claimId: string, paId: string) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { error } = await supabase.from('claims').update({ public_adjuster_id: paId }).eq('id', claimId);
    if (error) throw error;
  },

  // 12.15 Vincular Insured a un Claim
  async linkInsuredToClaim(claimId: string, insuredId: string) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { error } = await supabase.from('claims').update({ insured_id: insuredId }).eq('id', claimId);
    if (error) throw error;
  },

  // 13. Crear Claim Completo con sus Actores Vinculados
  async createClaim(claimData: {
    insuredId: string;
    carrier: string;
    claimNumber: string;
    policyNumber?: string;
    typeOfLoss: string;
    propertyAddress: string;
    city?: string;
    state?: string;
    zipCode?: string;
    dateOfLoss?: string;
    status?: 'Open' | 'Under Review' | 'Appraisal' | 'Settled' | 'Closed' | string;
    notes?: string;
    publicAdjusterId?: string;
    carrierRepId?: string;
    externalActorId?: string;
  }) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    
    // Insert claim payload
    const insertPayload: any = {
      insured_id: claimData.insuredId,
      carrier: claimData.carrier,
      claim_number: claimData.claimNumber,
      policy_number: claimData.policyNumber,
      type_of_loss: claimData.typeOfLoss,
      property_address: cleanAddress(claimData.propertyAddress),
      city: claimData.city || '',
      state: claimData.state || 'FL',
      zip_code: claimData.zipCode,
      date_of_loss: claimData.dateOfLoss,
      status: claimData.status || 'Open',
      notes: claimData.notes,
    };

    if (claimData.publicAdjusterId) {
      insertPayload.public_adjuster_id = claimData.publicAdjusterId;
    }

    const { data: claim, error: claimErr } = await supabase
      .from('claims')
      .insert(insertPayload)
      .select()
      .single();

    if (claimErr) throw claimErr;

    // Link Carrier Rep if provided
    if (claimData.carrierRepId) {
      await supabase.from('claim_carrier_representatives').insert({
        claim_id: claim.id,
        carrier_rep_id: claimData.carrierRepId,
        role_in_claim: 'Field Adjuster',
        is_primary: true,
      });
    }

    // Link External Actor if provided
    if (claimData.externalActorId) {
      await supabase.from('claim_external_actors').insert({
        claim_id: claim.id,
        external_actor_id: claimData.externalActorId,
        role_in_claim: 'Appraiser',
      });
    }

    return claim;
  },

  // 13.5 Actualizar Claim Existente
  async updateClaim(claimId: string, claimData: {
    insuredId: string;
    carrier: string;
    claimNumber: string;
    policyNumber?: string;
    typeOfLoss: string;
    propertyAddress: string;
    city?: string;
    state?: string;
    zipCode?: string;
    dateOfLoss?: string;
    status?: string;
    notes?: string;
    publicAdjusterId?: string;
    carrierRepId?: string;
    externalActorId?: string;
  }) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');

    const updatePayload: any = {
      insured_id: claimData.insuredId,
      carrier: claimData.carrier,
      claim_number: claimData.claimNumber,
      policy_number: claimData.policyNumber || null,
      type_of_loss: claimData.typeOfLoss,
      property_address: cleanAddress(claimData.propertyAddress),
      city: claimData.city || '',
      state: claimData.state || 'FL',
      zip_code: claimData.zipCode || null,
      date_of_loss: claimData.dateOfLoss || null,
      status: claimData.status || 'Open',
      notes: claimData.notes || null,
      public_adjuster_id: claimData.publicAdjusterId || null,
    };

    const { data: updated, error: claimErr } = await supabase
      .from('claims')
      .update(updatePayload)
      .eq('id', claimId)
      .select()
      .single();

    if (claimErr) throw claimErr;

    // Update Carrier Rep junction if provided
    if (claimData.carrierRepId) {
      await supabase.from('claim_carrier_representatives').delete().eq('claim_id', claimId);
      await supabase.from('claim_carrier_representatives').insert({
        claim_id: claimId,
        carrier_rep_id: claimData.carrierRepId,
        role_in_claim: 'Field Adjuster',
        is_primary: true,
      });
    }

    // Update External Actor junction if provided
    if (claimData.externalActorId) {
      await supabase.from('claim_external_actors').delete().eq('claim_id', claimId);
      await supabase.from('claim_external_actors').insert({
        claim_id: claimId,
        external_actor_id: claimData.externalActorId,
        role_in_claim: 'Appraiser',
      });
    }

    return updated;
  },

  // 13.6 Eliminar Claim
  async deleteClaim(claimId: string) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
    const { error } = await supabase
      .from('claims')
      .delete()
      .eq('id', claimId);
    if (error) throw error;
    return true;
  },

  // 14. Crear Evento / Inspección para un Claim
  async createEvent(eventData: {
    claimId: string;
    eventType: string;
    publicAdjusterId?: string;
    status?: EventStatus;
    coordinationStage?: CoordinationStage;
    location: string;
    notes?: string;
    lockboxCode?: string;
    gateCode?: string;
    accessInstructions?: string;
    finalDate?: string;
    finalStartTime?: string;
    finalEndTime?: string;
    sendCalendarInvite?: boolean;
    openAvailabilityActor?: 'insured' | 'pa' | 'carrier' | null;
    openAvailabilityNotes?: string | null;
    slotsOriginator?: 'carrier' | 'insured' | 'pa' | 'office' | null;
    coordinationSequence?: ('carrier' | 'pa' | 'insured')[] | null;
    participants?: {
      participantType: 'insured' | 'public_adjuster' | 'carrier_representative' | 'external_actor' | 'office';
      roleType?: ParticipantRole;
      publicAdjusterId?: string;
      carrierRepId?: string;
      externalActorId?: string;
      insuredId?: string;
      customName?: string;
      customEmail?: string;
      customPhone?: string;
    }[];
  }) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');

    const isDirectConfirm = Boolean(eventData.finalDate && eventData.finalStartTime) || eventData.coordinationStage === '4_confirmed';
    const finalStage: CoordinationStage = isDirectConfirm ? '4_confirmed' : (eventData.coordinationStage || '1_awaiting_carrier_slots');
    const finalStatus: EventStatus = isDirectConfirm ? 'scheduled' : (eventData.status || 'coordinating');

    // Build notes with open availability & slots originator & coordination order if provided
    let combinedNotes = eventData.notes || '';
    if (eventData.openAvailabilityActor) {
      const openTag = `[OpenAvailability: ${eventData.openAvailabilityActor}${eventData.openAvailabilityNotes ? ` | ${eventData.openAvailabilityNotes}` : ''}]`;
      combinedNotes = combinedNotes ? `${combinedNotes}\n${openTag}` : openTag;
    }
    if (eventData.coordinationSequence && eventData.coordinationSequence.length > 0) {
      const orderTag = `[CoordinationOrder: ${eventData.coordinationSequence.join(' -> ')}]`;
      combinedNotes = combinedNotes ? `${combinedNotes}\n${orderTag}` : orderTag;
      if (!eventData.slotsOriginator) {
        eventData.slotsOriginator = eventData.coordinationSequence[0];
      }
    }
    if (eventData.slotsOriginator) {
      const origTag = `[SlotsOriginator: ${eventData.slotsOriginator}]`;
      combinedNotes = combinedNotes ? `${combinedNotes}\n${origTag}` : origTag;
    }

    const insertPayload: any = {
      claim_id: eventData.claimId,
      event_type: eventData.eventType || 'Initial Inspection',
      status: finalStatus,
      coordination_stage: finalStage,
      location: eventData.location,
      lockbox_code: eventData.lockboxCode || null,
      gate_code: eventData.gateCode || null,
      access_instructions: eventData.accessInstructions || null,
      notes: combinedNotes,
      final_date: isDirectConfirm ? eventData.finalDate || null : null,
      final_start_time: isDirectConfirm ? eventData.finalStartTime || null : null,
      final_end_time: isDirectConfirm ? (eventData.finalEndTime || '12:00:00') : null,
    };

    if (eventData.publicAdjusterId) {
      insertPayload.public_adjuster_id = eventData.publicAdjusterId;
    }

    let newEvent: any = null;
    const { data: firstTry, error: eventErr } = await supabase
      .from('events')
      .insert(insertPayload)
      .select()
      .single();

    if (eventErr) {
      if (insertPayload.public_adjuster_id && (eventErr.code === '42703' || eventErr.message?.includes('public_adjuster_id'))) {
        delete insertPayload.public_adjuster_id;
        const { data: retryData, error: retryErr } = await supabase
          .from('events')
          .insert(insertPayload)
          .select()
          .single();
        if (retryErr) throw retryErr;
        newEvent = retryData;
      } else {
        throw eventErr;
      }
    } else {
      newEvent = firstTry;
    }

    // Participants handling: ensure assigned PA participant is preserved
    let finalParticipants = eventData.participants ? [...eventData.participants] : [];
    if (eventData.publicAdjusterId && !finalParticipants.some(p => p.participantType === 'public_adjuster' && (!p.roleType || p.roleType === 'actor'))) {
      finalParticipants.push({
        participantType: 'public_adjuster',
        roleType: 'actor',
        publicAdjusterId: eventData.publicAdjusterId
      });
    }

    if (finalParticipants.length > 0) {
      const payload = finalParticipants.map(p => ({
        event_id: newEvent.id,
        participant_type: p.participantType,
        role_type: p.roleType || 'actor',
        public_adjuster_id: p.publicAdjusterId || null,
        carrier_rep_id: p.carrierRepId || null,
        external_actor_id: p.externalActorId || null,
        insured_id: p.insuredId || null,
        custom_name: p.customName || null,
        custom_email: p.customEmail || null,
        custom_phone: p.customPhone || null,
      }));

      const { error: partErr } = await supabase.from('event_participants').insert(payload);
      if (partErr) console.warn('Error inserting participants:', partErr);
    }

    // Record in audit log
    if (isDirectConfirm) {
      await supabase.from('coordination_logs').insert({
        event_id: newEvent.id,
        contact_target: 'internal',
        contact_target_name: 'Coordinator',
        channel: 'other',
        notes: `⚡ Event created directly as Confirmed for ${eventData.finalDate} (${eventData.finalStartTime?.slice(0, 5)} - ${eventData.finalEndTime ? eventData.finalEndTime.slice(0, 5) : 'End'}).`,
      });
    } else {
      await supabase.from('coordination_logs').insert({
        event_id: newEvent.id,
        contact_target: 'internal',
        contact_target_name: 'System',
        channel: 'other',
        notes: `📋 New coordination event initiated (${eventData.eventType || 'Initial Inspection'}).`,
      });
    }

    return newEvent;
  },

  // 14.1 Actualizar Evento / Inspección existente
  async updateEvent(eventId: string, eventData: {
    eventType?: string;
    publicAdjusterId?: string | null;
    status?: EventStatus;
    coordinationStage?: CoordinationStage;
    location?: string;
    notes?: string;
    lockboxCode?: string;
    gateCode?: string;
    accessInstructions?: string;
    finalDate?: string;
    finalStartTime?: string;
    finalEndTime?: string;
    slotsOriginator?: 'carrier' | 'insured' | 'pa' | 'office' | null;
    coordinationSequence?: ('carrier' | 'pa' | 'insured')[] | null;
    participants?: {
      participantType: 'insured' | 'public_adjuster' | 'carrier_representative' | 'external_actor' | 'office';
      roleType?: ParticipantRole;
      publicAdjusterId?: string;
      carrierRepId?: string;
      externalActorId?: string;
      insuredId?: string;
      customName?: string;
      customEmail?: string;
      customPhone?: string;
    }[];
  }) {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');

    let updatedNotes = eventData.notes;
    if (eventData.coordinationSequence !== undefined || eventData.slotsOriginator !== undefined) {
      let baseNotes = (eventData.notes !== undefined ? eventData.notes : '')
        .replace(/\[CoordinationOrder:[^\]]*\]/g, '')
        .replace(/\[SlotsOriginator:[^\]]*\]/g, '')
        .trim();
      const tags: string[] = [];
      if (eventData.coordinationSequence && eventData.coordinationSequence.length > 0) {
        tags.push(`[CoordinationOrder: ${eventData.coordinationSequence.join(' -> ')}]`);
        if (!eventData.slotsOriginator) {
          tags.push(`[SlotsOriginator: ${eventData.coordinationSequence[0]}]`);
        }
      }
      if (eventData.slotsOriginator) {
        tags.push(`[SlotsOriginator: ${eventData.slotsOriginator}]`);
      }
      updatedNotes = baseNotes ? `${baseNotes}\n${tags.join('\n')}` : tags.join('\n');
    }

    const updatePayload: any = {
      updated_at: new Date().toISOString(),
    };
    if (eventData.eventType !== undefined) updatePayload.event_type = eventData.eventType;
    if (eventData.status !== undefined) updatePayload.status = eventData.status;
    if (eventData.coordinationStage !== undefined) updatePayload.coordination_stage = eventData.coordinationStage;
    if (eventData.location !== undefined) updatePayload.location = eventData.location;
    if (eventData.lockboxCode !== undefined) updatePayload.lockbox_code = eventData.lockboxCode || null;
    if (eventData.gateCode !== undefined) updatePayload.gate_code = eventData.gateCode || null;
    if (eventData.accessInstructions !== undefined) updatePayload.access_instructions = eventData.accessInstructions || null;
    if (updatedNotes !== undefined) updatePayload.notes = updatedNotes;
    if (eventData.finalDate !== undefined) updatePayload.final_date = eventData.finalDate || null;
    if (eventData.finalStartTime !== undefined) updatePayload.final_start_time = eventData.finalStartTime || null;
    if (eventData.finalEndTime !== undefined) updatePayload.final_end_time = eventData.finalEndTime || null;
    if (eventData.publicAdjusterId !== undefined) {
      updatePayload.public_adjuster_id = eventData.publicAdjusterId || null;
    }

    let updatedEvent: any = null;
    const { data: firstTry, error: eventErr } = await supabase
      .from('events')
      .update(updatePayload)
      .eq('id', eventId)
      .select()
      .single();

    if (eventErr) {
      if (updatePayload.public_adjuster_id !== undefined && (eventErr.code === '42703' || eventErr.message?.includes('public_adjuster_id'))) {
        delete updatePayload.public_adjuster_id;
        const { data: retryData, error: retryErr } = await supabase
          .from('events')
          .update(updatePayload)
          .eq('id', eventId)
          .select()
          .single();
        if (retryErr) throw retryErr;
        updatedEvent = retryData;
      } else {
        throw eventErr;
      }
    } else {
      updatedEvent = firstTry;
    }

    // Actualizar participantes si se proveen
    if (eventData.participants !== undefined) {
      await supabase.from('event_participants').delete().eq('event_id', eventId);

      if (eventData.participants.length > 0) {
        const payload = eventData.participants.map(p => ({
          event_id: eventId,
          participant_type: p.participantType,
          role_type: p.roleType || 'actor',
          public_adjuster_id: p.publicAdjusterId || null,
          carrier_rep_id: p.carrierRepId || null,
          external_actor_id: p.externalActorId || null,
          insured_id: p.insuredId || null,
          custom_name: p.customName || null,
          custom_email: p.customEmail || null,
          custom_phone: p.customPhone || null,
        }));

        const { error: partErr } = await supabase.from('event_participants').insert(payload);
        if (partErr) console.warn('Error re-inserting participants:', partErr);
      }
    } else if (eventData.publicAdjusterId !== undefined) {
      // Si sólo se cambió el publicAdjusterId pero no se pasaron participants completos
      try {
        const { data: existingParts } = await supabase
          .from('event_participants')
          .select('*')
          .eq('event_id', eventId)
          .eq('participant_type', 'public_adjuster');

        const primary = (existingParts || []).find(p => !p.role_type || p.role_type === 'actor');
        if (eventData.publicAdjusterId) {
          if (primary) {
            await supabase
              .from('event_participants')
              .update({ public_adjuster_id: eventData.publicAdjusterId })
              .eq('id', primary.id);
          } else {
            await supabase
              .from('event_participants')
              .insert({
                event_id: eventId,
                participant_type: 'public_adjuster',
                role_type: 'actor',
                public_adjuster_id: eventData.publicAdjusterId,
              });
          }
        } else if (primary) {
          await supabase
            .from('event_participants')
            .delete()
            .eq('id', primary.id);
        }
      } catch (pErr) {
        console.warn('Error syncing event participant for PA update:', pErr);
      }
    }

    return updatedEvent;
  },

  // 14.2 Actualizar exclusivamente el Public Adjuster (PA) asignado a una cita / evento
  async updateEventPa(eventId: string, publicAdjusterId: string | null): Promise<void> {
    if (!isSupabaseConfigured) return;

    // 1. Intentar actualizar en tabla events
    try {
      const { error: evtErr } = await supabase
        .from('events')
        .update({ public_adjuster_id: publicAdjusterId || null })
        .eq('id', eventId);
      if (evtErr && !evtErr.message?.includes('column')) {
        console.warn('Warning updating events.public_adjuster_id:', evtErr.message);
      }
    } catch (err) {
      console.warn('Column public_adjuster_id may not exist yet in events table:', err);
    }

    // 2. Sincronizar en event_participants
    try {
      const { data: existingParts } = await supabase
        .from('event_participants')
        .select('*')
        .eq('event_id', eventId)
        .eq('participant_type', 'public_adjuster');

      const primary = (existingParts || []).find(p => !p.role_type || p.role_type === 'actor');

      if (publicAdjusterId) {
        if (primary) {
          await supabase
            .from('event_participants')
            .update({ public_adjuster_id: publicAdjusterId })
            .eq('id', primary.id);
        } else {
          await supabase
            .from('event_participants')
            .insert({
              event_id: eventId,
              participant_type: 'public_adjuster',
              role_type: 'actor',
              public_adjuster_id: publicAdjusterId,
            });
        }
      } else if (primary) {
        await supabase
          .from('event_participants')
          .delete()
          .eq('id', primary.id);
      }

      // 3. Registrar en coordination_logs
      let paName = 'Unassigned';
      if (publicAdjusterId) {
        const { data: paData } = await supabase
          .from('public_adjusters')
          .select('name')
          .eq('id', publicAdjusterId)
          .maybeSingle();
        if (paData?.name) paName = paData.name;
      }

      await supabase.from('coordination_logs').insert({
        event_id: eventId,
        contact_target: 'pa',
        contact_target_name: paName,
        channel: 'system_reset',
        notes: `🎯 Inspection assigned PA updated to: ${paName}`,
      });
    } catch (partErr: any) {
      console.warn('Error syncing event_participants for PA assignment:', partErr?.message);
    }
  },

  // 13.9 Eliminar Evento de Coordinación
  async deleteEvent(eventId: string) {
    if (!isSupabaseConfigured) return;
    const { error } = await supabase.from('events').delete().eq('id', eventId);
    if (error) throw error;
  },

  // 14. Get Unique Carriers from existing database records
  async getUniqueCarriers(): Promise<string[]> {
    if (!isSupabaseConfigured) return [];
    try {
      const [claimsRes, repsRes] = await Promise.all([
        supabase.from('claims').select('carrier'),
        supabase.from('carrier_representatives').select('carrier_name'),
      ]);
      const set = new Set<string>();
      (claimsRes.data || []).forEach((c: any) => { if (c.carrier) set.add(c.carrier.trim()); });
      (repsRes.data || []).forEach((r: any) => { if (r.carrier_name) set.add(r.carrier_name.trim()); });
      return Array.from(set);
    } catch (e) {
      console.warn('Error fetching unique carriers:', e);
      return [];
    }
  },

  // 15. Get Unique Event Types from existing database events
  async getUniqueEventTypes(): Promise<string[]> {
    if (!isSupabaseConfigured) return [];
    try {
      const { data } = await supabase.from('events').select('event_type');
      const set = new Set<string>();
      (data || []).forEach((e: any) => {
        if (e.event_type && typeof e.event_type === 'string') {
          set.add(e.event_type.trim());
        }
      });
      return Array.from(set);
    } catch (e) {
      console.warn('Error fetching unique event types:', e);
      return [];
    }
  },

  // 16. PA Unavailabilities (Ausencias / Vacaciones de PAs)
  async getPaUnavailabilities(paId?: string): Promise<PaUnavailability[]> {
    if (!isSupabaseConfigured) return [];
    try {
      let query = supabase
        .from('pa_unavailabilities')
        .select('*')
        .order('start_date', { ascending: true });

      if (paId) {
        query = query.eq('public_adjuster_id', paId);
      }

      const { data, error } = await query;
      if (error) {
        console.warn('Error fetching pa_unavailabilities:', error.message);
        return [];
      }

      return (data || []).map((row: any) => ({
        id: row.id,
        publicAdjusterId: row.public_adjuster_id,
        startDate: row.start_date,
        endDate: row.end_date,
        isAllDay: row.is_all_day !== false,
        startTime: row.start_time ? row.start_time.slice(0, 5) : null,
        endTime: row.end_time ? row.end_time.slice(0, 5) : null,
        reason: row.reason || 'Vacaciones',
        notes: row.notes,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      }));
    } catch (e) {
      console.warn('Error fetching pa_unavailabilities:', e);
      return [];
    }
  },

  async createPaUnavailability(data: {
    publicAdjusterId: string;
    startDate: string;
    endDate: string;
    isAllDay?: boolean;
    startTime?: string | null;
    endTime?: string | null;
    reason?: string;
    notes?: string;
  }): Promise<PaUnavailability> {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured');

    const isAllDay = data.isAllDay !== false;
    const startTime = !isAllDay && data.startTime ? data.startTime : null;
    const endTime = !isAllDay && data.endTime ? data.endTime : null;

    const { data: row, error } = await supabase
      .from('pa_unavailabilities')
      .insert({
        public_adjuster_id: data.publicAdjusterId,
        start_date: data.startDate,
        end_date: data.endDate,
        is_all_day: isAllDay,
        start_time: startTime,
        end_time: endTime,
        reason: data.reason || 'Vacaciones',
        notes: data.notes || null
      })
      .select()
      .single();

    if (error) throw error;

    return {
      id: row.id,
      publicAdjusterId: row.public_adjuster_id,
      startDate: row.start_date,
      endDate: row.end_date,
      isAllDay: row.is_all_day !== false,
      startTime: row.start_time ? row.start_time.slice(0, 5) : null,
      endTime: row.end_time ? row.end_time.slice(0, 5) : null,
      reason: row.reason,
      notes: row.notes,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  },

  async deletePaUnavailability(id: string): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    const { error } = await supabase.from('pa_unavailabilities').delete().eq('id', id);
    if (error) {
      console.warn('Error deleting pa_unavailability:', error.message);
      return false;
    }
    return true;
  },

  checkPaConflict(
    paId: string | null | undefined,
    dateStr: string | null | undefined,
    unavailabilities: PaUnavailability[],
    startTime?: string | null,
    endTime?: string | null
  ): PaUnavailability | null {
    if (!paId || !dateStr || !unavailabilities || unavailabilities.length === 0) return null;
    const dateFormatted = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr.trim();
    if (!dateFormatted) return null;

    const normTime = (t?: string | null) => (t ? t.slice(0, 5) : '');
    const reqStart = normTime(startTime);
    const reqEnd = normTime(endTime);

    const conflict = unavailabilities.find((u) => {
      if (u.publicAdjusterId !== paId) return false;
      if (dateFormatted < u.startDate || dateFormatted > u.endDate) return false;

      // Full-day absence (or absence without specific time bounds)
      if (u.isAllDay !== false || !u.startTime || !u.endTime) {
        return true;
      }

      // Hourly / partial day absence:
      // If appointment start & end times are provided, check for temporal overlap
      if (reqStart && reqEnd) {
        const uStart = normTime(u.startTime);
        const uEnd = normTime(u.endTime);
        return reqStart < uEnd && reqEnd > uStart;
      }

      // If no appointment time is specified, treat as potential conflict for that day
      return true;
    });

    return conflict || null;
  }
};

export function hasEventSentCalendarNotice(event?: CoordinationEvent | null): boolean {
  if (!event) return false;
  if (event.noticeSentAt) return true;
  const logs = event.logs || [];
  return logs.some((l) => {
    const notes = (l.notes || '').toLowerCase();
    return (
      l.channel === 'email' &&
      (notes.includes('calendar') || notes.includes('.ics') || notes.includes('invitation'))
    );
  });
}

export function hasEventSentPaSlotsNotice(event?: CoordinationEvent | null): boolean {
  if (!event) return false;
  const logs = event.logs || [];
  return logs.some((l) => {
    const notes = (l.notes || '').toLowerCase();
    return (
      l.channel === 'email' &&
      (l.contactTarget === 'pa' || notes.includes('pa') || notes.includes('public adjuster'))
    );
  });
}

export function hasEventSentInsuredSlotsNotice(event?: CoordinationEvent | null): boolean {
  if (!event) return false;
  const logs = event.logs || [];
  return logs.some((l) => {
    const notes = (l.notes || '').toLowerCase();
    return (
      l.channel === 'email' &&
      (l.contactTarget === 'insured' || notes.includes('insured') || notes.includes('asegurado'))
    );
  });
}
