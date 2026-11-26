import { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  X,
  Briefcase,
  Building2,
  CalendarCheck,
  Scale,
  User,
  Shield,
  Phone,
  Mail,
  RefreshCw,
  SlidersHorizontal,
  Award,
  Palmtree,
  GitMerge,
  ArrowRight,
  ChevronDown,
  FolderOpen,
  ExternalLink
} from 'lucide-react';
import { schedulingService } from '../lib/schedulingService';
import { appSettingsService } from '../lib/appSettingsService';
import { PaAbsenceModal } from './PaAbsenceModal';
import { format12Hour } from '../lib/timezoneUtils';
import type {
  PublicAdjuster,
  CarrierRepresentative,
  ExternalActor,
  Insured,
  Claim,
  CoordinationEvent,
  PaUnavailability
} from '../types';

export type CatalogCategory =
  | 'pas'
  | 'carrier_reps'
  | 'external_actors'
  | 'carriers'
  | 'event_types'
  | 'insureds'
  | 'roles';

export function formatPaRole(role?: string): string {
  if (!role) return 'Public Adjuster';
  if (role === 'adjuster') return 'Public Adjuster';
  if (role === 'senior_adjuster') return 'Senior Public Adjuster';
  if (role === 'director') return 'Managing Director';
  if (role === 'apprentice') return 'Assistant / Apprentice';
  return role.replace(/_/g, ' ');
}

interface MasterCatalogsViewProps {
  claims: Claim[];
  events: CoordinationEvent[];
  onDataRefresh: () => Promise<unknown>;
  onSelectClaim?: (claim: Claim) => void;
}

const PRESET_COLORS = [
  '#0284c7', // Sky Blue
  '#059669', // Emerald
  '#7c3aed', // Purple
  '#d97706', // Amber
  '#e11d48', // Rose
  '#0891b2', // Cyan
  '#4f46e5', // Indigo
  '#475569', // Slate
  '#b91c1c', // Crimson
  '#0d9488', // Teal
];


const PA_FIRST_NAME_CANONICAL: Record<string, string> = {
  pedro: 'peter', peter: 'peter', pete: 'peter',
  jose: 'joseph', joseph: 'joseph', joe: 'joseph', joey: 'joseph', pepe: 'joseph',
  juan: 'john', john: 'john', johnny: 'john', jon: 'john',
  carlos: 'charles', charles: 'charles', charlie: 'charles',
  miguel: 'michael', michael: 'michael', mike: 'michael',
  roberto: 'robert', robert: 'robert', rob: 'robert', bob: 'robert',
  ricardo: 'richard', richard: 'richard', rick: 'richard', rich: 'richard',
  eduardo: 'edward', edward: 'edward', ed: 'edward', eddie: 'edward',
  guillermo: 'william', william: 'william', will: 'william', bill: 'william',
  jorge: 'george', george: 'george',
  luis: 'louis', louis: 'louis',
  francisco: 'frank', frank: 'frank',
  enrique: 'henry', henry: 'henry',
  alejandro: 'alexander', alexander: 'alexander', alex: 'alexander',
  daniel: 'daniel', dan: 'daniel', danny: 'daniel',
  christopher: 'christopher', cristobal: 'christopher', chris: 'christopher',
  jacob: 'jacob', jacobo: 'jacob', jake: 'jacob', jakey: 'jacob',
  joshua: 'joshua', josue: 'joshua', josh: 'joshua',
  gregory: 'gregory', gregorio: 'gregory', greg: 'gregory',
  david: 'david', dave: 'david',
  andres: 'andrew', andrew: 'andrew', andy: 'andrew',
  antonio: 'anthony', anthony: 'anthony', tony: 'anthony',
  manuel: 'manuel', manny: 'manuel',
  rafael: 'rafael', rafa: 'rafael', ralph: 'rafael',
};

function normalizePaNameForDup(name: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.'’]/g, '')
    .replace(/[-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getPaCanonicalFirst(name: string): string {
  const first = normalizePaNameForDup(name).split(' ')[0] || '';
  return PA_FIRST_NAME_CANONICAL[first] || first;
}

function getPaCanonicalScore(pa: PublicAdjuster): number {
  let score = 0;
  if (pa.isActive !== false) score += 1000;
  if (pa.email?.trim()) score += 200;
  if (pa.phone?.trim()) score += 100;
  if (!/[,/&;+]/.test(pa.name)) score += 150;
  if (normalizePaNameForDup(pa.name).split(' ').length >= 2) score += 80;
  return score;
}

export function MasterCatalogsView({ claims, events, onDataRefresh, onSelectClaim }: MasterCatalogsViewProps) {
  // Navigation & Category State
  const [activeCategory, setActiveCategory] = useState<CatalogCategory>('pas');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDuplicatesOnly, setFilterDuplicatesOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [actionSuccessMsg, setActionSuccessMsg] = useState<string | null>(null);

  // Entities Data State
  const [pas, setPas] = useState<PublicAdjuster[]>([]);
  const [carrierReps, setCarrierReps] = useState<CarrierRepresentative[]>([]);
  const [externalActors, setExternalActors] = useState<ExternalActor[]>([]);
  const [insureds, setInsureds] = useState<Insured[]>([]);
  const [carriers, setCarriers] = useState<string[]>([]);
  const [eventTypes, setEventTypes] = useState<string[]>([]);

  // Roles & Specializations Catalog State
  const [paRoles, setPaRoles] = useState<string[]>([]);
  const [carrierRepRoles, setCarrierRepRoles] = useState<string[]>([]);
  const [actorRoles, setActorRoles] = useState<string[]>([]);
  const [activeRoleSubTab, setActiveRoleSubTab] = useState<'pa' | 'carrier_rep' | 'actor'>('pa');

  // PA Unavailabilities / Absences State
  const [paUnavailabilities, setPaUnavailabilities] = useState<PaUnavailability[]>([]);
  const [selectedPaForAbsence, setSelectedPaForAbsence] = useState<PublicAdjuster | null>(null);
  const [isAbsenceModalOpen, setIsAbsenceModalOpen] = useState(false);

  // PA Merge / Deduplication Modal State
  const [mergeSourcePa, setMergeSourcePa] = useState<PublicAdjuster | null>(null);
  const [mergeTargetPaId, setMergeTargetPaId] = useState<string>('');
  const [mergingPa, setMergingPa] = useState(false);

  // Expanded Assigned Claims Dropdown State (per actor card)
  const [expandedClaimsCards, setExpandedClaimsCards] = useState<Record<string, boolean>>({});
  const toggleExpandClaims = (cardKey: string) => {
    setExpandedClaimsCards((prev) => ({ ...prev, [cardKey]: !prev[cardKey] }));
  };

  // Modals & Editing State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<any | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<{ id?: string; name: string; type: CatalogCategory; count?: number; roleGroup?: 'pa' | 'carrier_rep' | 'actor' } | null>(null);
  const [updateLinkedRecords, setUpdateLinkedRecords] = useState(true);

  // Form Fields State
  const [formData, setFormData] = useState<Record<string, any>>({});

  // Fetch all catalogs on mount
  const loadCatalogs = async () => {
    setLoading(true);
    try {
      const [
        fetchedPas,
        fetchedReps,
        fetchedActors,
        fetchedInsureds,
        fetchedCarriers,
        fetchedEventTypes,
        fetchedPaRoles,
        fetchedRepRoles,
        fetchedActorRoles,
        fetchedUnavailabilities,
      ] = await Promise.all([
        schedulingService.getPublicAdjusters(true),
        schedulingService.getCarrierReps(),
        schedulingService.getExternalActors(),
        schedulingService.getInsureds(),
        appSettingsService.getCustomCarriers(),
        appSettingsService.getCustomEventTypes(),
        appSettingsService.getCustomPaRoles(),
        appSettingsService.getCustomCarrierRepRoles(),
        appSettingsService.getCustomActorRoles(),
        schedulingService.getPaUnavailabilities(),
      ]);

      setPas(fetchedPas);
      setCarrierReps(fetchedReps);
      setExternalActors(fetchedActors);
      setInsureds(fetchedInsureds);
      setPaUnavailabilities(fetchedUnavailabilities);

      // Merge with any distinct values found in claims or events to ensure 100% visibility
      const claimsCarriers = claims.map(c => c.carrier?.trim()).filter(Boolean);
      const allUniqueCarriers = Array.from(new Set([...fetchedCarriers, ...claimsCarriers])).sort((a, b) => a.localeCompare(b));
      setCarriers(allUniqueCarriers);

      const eventsTypes = events.map(e => e.eventType?.trim()).filter(Boolean);
      const allUniqueTypes = Array.from(new Set([...fetchedEventTypes, ...eventsTypes])).sort((a, b) => a.localeCompare(b));
      setEventTypes(allUniqueTypes);

      // Merge dynamic roles with existing records
      const existingPaRoles = fetchedPas.map(p => formatPaRole(p.role)).filter(Boolean);
      setPaRoles(Array.from(new Set([...fetchedPaRoles, ...existingPaRoles])).sort((a, b) => a.localeCompare(b)));

      const existingRepRoles = fetchedReps.map(r => r.typeOfRepresentative?.trim()).filter(Boolean);
      setCarrierRepRoles(Array.from(new Set([...fetchedRepRoles, ...existingRepRoles])).sort((a, b) => a.localeCompare(b)));

      const existingActorRoles = fetchedActors.map(a => a.typeOfActor?.trim()).filter(Boolean);
      setActorRoles(Array.from(new Set([...fetchedActorRoles, ...existingActorRoles])).sort((a, b) => a.localeCompare(b)));
    } catch (err) {
      console.error('Error loading master catalogs:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalogs();

    const handlePaRoles = (e: any) => { if (e.detail) setPaRoles(e.detail); };
    const handleRepRoles = (e: any) => { if (e.detail) setCarrierRepRoles(e.detail); };
    const handleActorRoles = (e: any) => { if (e.detail) setActorRoles(e.detail); };

    window.addEventListener('custom_pa_roles_updated', handlePaRoles);
    window.addEventListener('custom_carrier_rep_roles_updated', handleRepRoles);
    window.addEventListener('custom_actor_roles_updated', handleActorRoles);

    return () => {
      window.removeEventListener('custom_pa_roles_updated', handlePaRoles);
      window.removeEventListener('custom_carrier_rep_roles_updated', handleRepRoles);
      window.removeEventListener('custom_actor_roles_updated', handleActorRoles);
    };
  }, []);

  const triggerFeedback = (msg: string) => {
    setActionSuccessMsg(msg);
    setTimeout(() => setActionSuccessMsg(null), 4000);
  };

  // --------------------------------------------------------------------------
  // COUNTS & USAGE ANALYSIS (To prevent orphans and duplicates)
  // --------------------------------------------------------------------------
  const carrierUsageMap = useMemo(() => {
    const map: Record<string, number> = {};
    claims.forEach(c => {
      const norm = (c.carrier || '').trim().toLowerCase();
      if (norm) map[norm] = (map[norm] || 0) + 1;
    });
    return map;
  }, [claims]);

  const eventTypeUsageMap = useMemo(() => {
    const map: Record<string, number> = {};
    events.forEach(e => {
      const norm = (e.eventType || '').trim().toLowerCase();
      if (norm) map[norm] = (map[norm] || 0) + 1;
    });
    return map;
  }, [events]);

  const claimById = useMemo(() => {
    const map = new Map<string, Claim>();
    claims.forEach(c => map.set(c.id, c));
    return map;
  }, [claims]);

  const paClaimsMap = useMemo(() => {
    const map: Record<string, Claim[]> = {};
    claims.forEach(c => {
      if (c.publicAdjusterId) {
        if (!map[c.publicAdjusterId]) map[c.publicAdjusterId] = [];
        map[c.publicAdjusterId].push(c);
      }
    });
    return map;
  }, [claims]);

  const paUsageMap = useMemo(() => {
    const map: Record<string, number> = {};
    Object.entries(paClaimsMap).forEach(([id, list]) => {
      map[id] = list.length;
    });
    return map;
  }, [paClaimsMap]);

  const paEventUsageMap = useMemo(() => {
    const map: Record<string, number> = {};
    events.forEach(e => {
      const ids = new Set<string>();
      if (e.publicAdjusterId) ids.add(e.publicAdjusterId);
      (e.participants || []).forEach(p => {
        if (p.publicAdjusterId) ids.add(p.publicAdjusterId);
      });
      ids.forEach(id => {
        map[id] = (map[id] || 0) + 1;
      });
    });
    return map;
  }, [events]);

  const carrierRepClaimsMap = useMemo(() => {
    const map: Record<string, Map<string, Claim>> = {};
    const addClaim = (repId: string, c: Claim) => {
      if (!map[repId]) map[repId] = new Map<string, Claim>();
      map[repId].set(c.id, c);
    };
    claims.forEach(c => {
      (c.carrierReps || []).forEach(r => addClaim(r.id, c));
    });
    events.forEach(e => {
      const linkedClaim = claimById.get(e.claimId);
      if (!linkedClaim) return;
      (e.participants || []).forEach(p => {
        if (p.carrierRepId) addClaim(p.carrierRepId, linkedClaim);
      });
    });
    const out: Record<string, Claim[]> = {};
    Object.entries(map).forEach(([id, m]) => {
      out[id] = Array.from(m.values());
    });
    return out;
  }, [claims, events, claimById]);

  const externalActorClaimsMap = useMemo(() => {
    const map: Record<string, Map<string, Claim>> = {};
    const addClaim = (actorId: string, c: Claim) => {
      if (!map[actorId]) map[actorId] = new Map<string, Claim>();
      map[actorId].set(c.id, c);
    };
    claims.forEach(c => {
      (c.externalActors || []).forEach(a => addClaim(a.id, c));
    });
    events.forEach(e => {
      const linkedClaim = claimById.get(e.claimId);
      if (!linkedClaim) return;
      (e.participants || []).forEach(p => {
        if (p.externalActorId) addClaim(p.externalActorId, linkedClaim);
      });
    });
    const out: Record<string, Claim[]> = {};
    Object.entries(map).forEach(([id, m]) => {
      out[id] = Array.from(m.values());
    });
    return out;
  }, [claims, events, claimById]);

  const insuredClaimsMap = useMemo(() => {
    const map: Record<string, Claim[]> = {};
    claims.forEach(c => {
      if (c.insuredId) {
        if (!map[c.insuredId]) map[c.insuredId] = [];
        map[c.insuredId].push(c);
      }
    });
    return map;
  }, [claims]);

  const insuredUsageMap = useMemo(() => {
    const map: Record<string, number> = {};
    Object.entries(insuredClaimsMap).forEach(([id, list]) => {
      map[id] = list.length;
    });
    return map;
  }, [insuredClaimsMap]);

  const paRoleUsageMap = useMemo(() => {
    const map: Record<string, number> = {};
    pas.forEach(p => {
      const r = formatPaRole(p.role).trim().toLowerCase();
      if (r) map[r] = (map[r] || 0) + 1;
    });
    return map;
  }, [pas]);

  const carrierRepRoleUsageMap = useMemo(() => {
    const map: Record<string, number> = {};
    carrierReps.forEach(r => {
      const t = (r.typeOfRepresentative || '').trim().toLowerCase();
      if (t) map[t] = (map[t] || 0) + 1;
    });
    return map;
  }, [carrierReps]);

  const actorRoleUsageMap = useMemo(() => {
    const map: Record<string, number> = {};
    externalActors.forEach(a => {
      const t = (a.typeOfActor || '').trim().toLowerCase();
      if (t) map[t] = (map[t] || 0) + 1;
    });
    return map;
  }, [externalActors]);

  // --------------------------------------------------------------------------
  // DUPLICATE DETECTORS (Smart similarity, bilingual nickname & case inspection)
  // --------------------------------------------------------------------------
  const duplicatePas = useMemo(() => {
    const exactMap = new Map<string, number>();
    const canonFirstMap = new Map<string, PublicAdjuster[]>();

    pas.forEach(p => {
      const norm = normalizePaNameForDup(p.name);
      exactMap.set(norm, (exactMap.get(norm) || 0) + 1);
      const cf = getPaCanonicalFirst(p.name);
      if (cf) {
        const arr = canonFirstMap.get(cf) || [];
        arr.push(p);
        canonFirstMap.set(cf, arr);
      }
    });

    return pas.filter(p => {
      const norm = normalizePaNameForDup(p.name);
      if ((exactMap.get(norm) || 0) > 1) return true;
      // Legacy multi-PA sync stubs (e.g. "Ivan, Peter" or "Chris / Joshua")
      if (/[,/&;+]/.test(p.name)) return true;
      // Same canonical first name (e.g. "Pedro Ramos", "Peter Ramos", "Peter")
      const cf = getPaCanonicalFirst(p.name);
      const sameFirst = canonFirstMap.get(cf) || [];
      if (sameFirst.length > 1) {
        // Flag if any member in the group is a single-word stub OR shares the same last name
        const tokens = norm.split(' ').filter(Boolean);
        const last = tokens.length >= 2 ? tokens[tokens.length - 1] : '';
        return sameFirst.some(other => {
          if (other.id === p.id) return false;
          const otherTokens = normalizePaNameForDup(other.name).split(' ').filter(Boolean);
          const otherLast = otherTokens.length >= 2 ? otherTokens[otherTokens.length - 1] : '';
          return !last || !otherLast || last === otherLast || last.startsWith(otherLast) || otherLast.startsWith(last);
        });
      }
      return false;
    });
  }, [pas]);

  const duplicatePaIdSet = useMemo(() => new Set(duplicatePas.map(p => p.id)), [duplicatePas]);

  const duplicateReps = useMemo(() => {
    const map = new Map<string, number>();
    carrierReps.forEach(r => {
      const key = `${r.carrierName.trim().toLowerCase()}_${r.name.trim().toLowerCase()}`;
      map.set(key, (map.get(key) || 0) + 1);
    });
    return carrierReps.filter(r => (map.get(`${r.carrierName.trim().toLowerCase()}_${r.name.trim().toLowerCase()}`) || 0) > 1);
  }, [carrierReps]);

  const duplicateActors = useMemo(() => {
    const map = new Map<string, number>();
    externalActors.forEach(a => {
      const key = `${a.typeOfActor.trim().toLowerCase()}_${a.name.trim().toLowerCase()}`;
      map.set(key, (map.get(key) || 0) + 1);
    });
    return externalActors.filter(a => (map.get(`${a.typeOfActor.trim().toLowerCase()}_${a.name.trim().toLowerCase()}`) || 0) > 1);
  }, [externalActors]);

  const duplicateCarriers = useMemo(() => {
    const map = new Map<string, number>();
    carriers.forEach(c => {
      const key = c.trim().toLowerCase();
      map.set(key, (map.get(key) || 0) + 1);
    });
    return carriers.filter(c => (map.get(c.trim().toLowerCase()) || 0) > 1);
  }, [carriers]);

  const duplicateEventTypes = useMemo(() => {
    const map = new Map<string, number>();
    eventTypes.forEach(t => {
      const key = t.trim().toLowerCase();
      map.set(key, (map.get(key) || 0) + 1);
    });
    return eventTypes.filter(t => (map.get(t.trim().toLowerCase()) || 0) > 1);
  }, [eventTypes]);

  const duplicateInsureds = useMemo(() => {
    const map = new Map<string, number>();
    insureds.forEach(i => {
      const key = i.name.trim().toLowerCase();
      map.set(key, (map.get(key) || 0) + 1);
    });
    return insureds.filter(i => (map.get(i.name.trim().toLowerCase()) || 0) > 1);
  }, [insureds]);

  // Current category duplicate list
  const currentCategoryDuplicates = useMemo(() => {
    switch (activeCategory) {
      case 'pas': return duplicatePas;
      case 'carrier_reps': return duplicateReps;
      case 'external_actors': return duplicateActors;
      case 'carriers': return duplicateCarriers;
      case 'event_types': return duplicateEventTypes;
      case 'insureds': return duplicateInsureds;
      default: return [];
    }
  }, [activeCategory, duplicatePas, duplicateReps, duplicateActors, duplicateCarriers, duplicateEventTypes, duplicateInsureds]);

  // --------------------------------------------------------------------------
  // FILTERED DATA
  // --------------------------------------------------------------------------
  const q = searchQuery.trim().toLowerCase();

  const filteredPas = useMemo(() => {
    let list = pas;
    if (filterDuplicatesOnly) {
      list = list.filter(p => duplicatePaIdSet.has(p.id));
    }
    if (!q) return list;
    return list.filter(p =>
      p.name.toLowerCase().includes(q) ||
      (p.email && p.email.toLowerCase().includes(q)) ||
      (p.phone && p.phone.toLowerCase().includes(q)) ||
      (p.role && p.role.toLowerCase().includes(q))
    );
  }, [pas, q, filterDuplicatesOnly, duplicatePaIdSet]);

  const filteredReps = useMemo(() => {
    let list = carrierReps;
    if (filterDuplicatesOnly) {
      const dupKeys = new Set(duplicateReps.map(r => `${r.carrierName.trim().toLowerCase()}_${r.name.trim().toLowerCase()}`));
      list = list.filter(r => dupKeys.has(`${r.carrierName.trim().toLowerCase()}_${r.name.trim().toLowerCase()}`));
    }
    if (!q) return list;
    return list.filter(r =>
      r.name.toLowerCase().includes(q) ||
      r.carrierName.toLowerCase().includes(q) ||
      (r.email && r.email.toLowerCase().includes(q)) ||
      (r.phone && r.phone.toLowerCase().includes(q)) ||
      (r.typeOfRepresentative && r.typeOfRepresentative.toLowerCase().includes(q))
    );
  }, [carrierReps, q, filterDuplicatesOnly, duplicateReps]);

  const filteredActors = useMemo(() => {
    let list = externalActors;
    if (filterDuplicatesOnly) {
      const dupKeys = new Set(duplicateActors.map(a => `${a.typeOfActor.trim().toLowerCase()}_${a.name.trim().toLowerCase()}`));
      list = list.filter(a => dupKeys.has(`${a.typeOfActor.trim().toLowerCase()}_${a.name.trim().toLowerCase()}`));
    }
    if (!q) return list;
    return list.filter(a =>
      a.name.toLowerCase().includes(q) ||
      a.typeOfActor.toLowerCase().includes(q) ||
      (a.company && a.company.toLowerCase().includes(q)) ||
      (a.email && a.email.toLowerCase().includes(q)) ||
      (a.phone && a.phone.toLowerCase().includes(q))
    );
  }, [externalActors, q, filterDuplicatesOnly, duplicateActors]);

  const filteredCarriers = useMemo(() => {
    let list = carriers;
    if (filterDuplicatesOnly) {
      const dupKeys = new Set(duplicateCarriers.map(c => c.trim().toLowerCase()));
      list = list.filter(c => dupKeys.has(c.trim().toLowerCase()));
    }
    if (!q) return list;
    return list.filter(c => c.toLowerCase().includes(q));
  }, [carriers, q, filterDuplicatesOnly, duplicateCarriers]);

  const filteredEventTypes = useMemo(() => {
    let list = eventTypes;
    if (filterDuplicatesOnly) {
      const dupKeys = new Set(duplicateEventTypes.map(t => t.trim().toLowerCase()));
      list = list.filter(t => dupKeys.has(t.trim().toLowerCase()));
    }
    if (!q) return list;
    return list.filter(t => t.toLowerCase().includes(q));
  }, [eventTypes, q, filterDuplicatesOnly, duplicateEventTypes]);

  const filteredInsureds = useMemo(() => {
    let list = insureds;
    if (filterDuplicatesOnly) {
      const dupKeys = new Set(duplicateInsureds.map(i => i.name.trim().toLowerCase()));
      list = list.filter(i => dupKeys.has(i.name.trim().toLowerCase()));
    }
    if (!q) return list;
    return list.filter(i =>
      i.name.toLowerCase().includes(q) ||
      (i.email && i.email.toLowerCase().includes(q)) ||
      (i.phone && i.phone.toLowerCase().includes(q))
    );
  }, [insureds, q, filterDuplicatesOnly, duplicateInsureds]);

  const filteredRoles = useMemo(() => {
    let list: { name: string; roleGroup: 'pa' | 'carrier_rep' | 'actor'; count: number }[] = [];
    if (activeRoleSubTab === 'pa') {
      list = paRoles.map(r => ({ name: r, roleGroup: 'pa', count: paRoleUsageMap[r.trim().toLowerCase()] || 0 }));
    } else if (activeRoleSubTab === 'carrier_rep') {
      list = carrierRepRoles.map(r => ({ name: r, roleGroup: 'carrier_rep', count: carrierRepRoleUsageMap[r.trim().toLowerCase()] || 0 }));
    } else {
      list = actorRoles.map(r => ({ name: r, roleGroup: 'actor', count: actorRoleUsageMap[r.trim().toLowerCase()] || 0 }));
    }

    if (!q) return list;
    return list.filter(item => item.name.toLowerCase().includes(q));
  }, [activeRoleSubTab, paRoles, carrierRepRoles, actorRoles, paRoleUsageMap, carrierRepRoleUsageMap, actorRoleUsageMap, q]);

  // --------------------------------------------------------------------------
  // LIVE DUPLICATE WARNING IN MODAL FORM
  // --------------------------------------------------------------------------
  const liveDuplicateWarning = useMemo(() => {
    if (!isModalOpen) return null;
    const nameVal = (formData.name || formData.carrierName || formData.typeName || formData.roleName || '').trim().toLowerCase();
    if (!nameVal) return null;

    if (activeCategory === 'pas') {
      const normInput = normalizePaNameForDup(nameVal);
      const inputCanonFirst = getPaCanonicalFirst(nameVal);
      const inputTokens = normInput.split(' ').filter(Boolean);
      const inputLast = inputTokens.length >= 2 ? inputTokens[inputTokens.length - 1] : '';

      const exists = pas.find(p => {
        if (p.id === editingItem?.id) return false;
        const pNorm = normalizePaNameForDup(p.name);
        if (pNorm === normInput) return true;
        if (getPaCanonicalFirst(p.name) === inputCanonFirst) {
          const pTokens = pNorm.split(' ').filter(Boolean);
          const pLast = pTokens.length >= 2 ? pTokens[pTokens.length - 1] : '';
          if (!inputLast || !pLast || inputLast === pLast) return true;
        }
        return false;
      });
      if (exists) return `Notice: A very similar Public Adjuster "${exists.name}" already exists. Avoid creating duplicates.`;
      if (formData.email) {
        const emailExists = pas.find(p => p.id !== editingItem?.id && p.email?.trim().toLowerCase() === formData.email.trim().toLowerCase());
        if (emailExists) return `Notice: A Public Adjuster with the email "${formData.email}" already exists.`;
      }
    } else if (activeCategory === 'carrier_reps') {
      const exists = carrierReps.find(r => r.id !== editingItem?.id && r.name.trim().toLowerCase() === nameVal && r.carrierName.trim().toLowerCase() === (formData.carrierName || '').trim().toLowerCase());
      if (exists) return `Notice: A representative named "${exists.name}" for "${exists.carrierName}" already exists.`;
    } else if (activeCategory === 'external_actors') {
      const exists = externalActors.find(a => a.id !== editingItem?.id && a.name.trim().toLowerCase() === nameVal && a.typeOfActor.trim().toLowerCase() === (formData.typeOfActor || '').trim().toLowerCase());
      if (exists) return `Notice: An external actor named "${exists.name}" as "${exists.typeOfActor}" already exists.`;
    } else if (activeCategory === 'carriers') {
      const exists = carriers.find(c => c.toLowerCase() !== editingItem?.toLowerCase() && c.trim().toLowerCase() === nameVal);
      if (exists) return `Notice: The carrier "${exists}" is already present in the catalog.`;
    } else if (activeCategory === 'event_types') {
      const exists = eventTypes.find(t => t.toLowerCase() !== editingItem?.toLowerCase() && t.trim().toLowerCase() === nameVal);
      if (exists) return `Notice: The event type "${exists}" is already present in the catalog.`;
    } else if (activeCategory === 'insureds') {
      const exists = insureds.find(i => i.id !== editingItem?.id && i.name.trim().toLowerCase() === nameVal);
      if (exists) return `Notice: An insured client with the name "${exists.name}" already exists.`;
    } else if (activeCategory === 'roles') {
      const group = formData.roleGroup || activeRoleSubTab;
      const targetList = group === 'pa' ? paRoles : group === 'carrier_rep' ? carrierRepRoles : actorRoles;
      const editingName = (editingItem?.name || editingItem || '').toLowerCase();
      const exists = targetList.find(r => r.toLowerCase() !== editingName && r.trim().toLowerCase() === nameVal);
      if (exists) return `Notice: The role/title "${exists}" already exists in this library.`;
    }
    return null;
  }, [isModalOpen, formData, activeCategory, editingItem, pas, carrierReps, externalActors, carriers, eventTypes, insureds, paRoles, carrierRepRoles, actorRoles, activeRoleSubTab]);

  // --------------------------------------------------------------------------
  // OPEN MODAL FOR CREATE / EDIT
  // --------------------------------------------------------------------------
  const openCreateModal = () => {
    setEditingItem(null);
    if (activeCategory === 'pas') {
      setFormData({
        name: '',
        role: paRoles[0] || 'Public Adjuster',
        email: '',
        phone: '',
        generalAvailability: '',
        colorCode: PRESET_COLORS[0],
        isActive: true,
      });
    } else if (activeCategory === 'carrier_reps') {
      setFormData({
        name: '',
        carrierName: carriers[0] || 'Citizens Property Insurance',
        typeOfRepresentative: carrierRepRoles[0] || 'Field Adjuster',
        phone: '',
        email: '',
        company: '',
        notes: '',
      });
    } else if (activeCategory === 'external_actors') {
      setFormData({
        name: '',
        typeOfActor: actorRoles[0] || 'Appraiser',
        company: '',
        phone: '',
        email: '',
        generalAvailability: '',
        notes: '',
      });
    } else if (activeCategory === 'carriers') {
      setFormData({ carrierName: '' });
    } else if (activeCategory === 'event_types') {
      setFormData({ typeName: '' });
    } else if (activeCategory === 'insureds') {
      setFormData({
        name: '',
        phone: '',
        email: '',
        generalAvailability: '',
        notes: '',
      });
    } else if (activeCategory === 'roles') {
      setFormData({
        roleName: '',
        roleGroup: activeRoleSubTab,
      });
    }
    setIsModalOpen(true);
  };

  const openEditModal = (item: any) => {
    setEditingItem(item);
    if (activeCategory === 'pas') {
      setFormData({
        name: item.name,
        role: formatPaRole(item.role),
        email: item.email || '',
        phone: item.phone || '',
        generalAvailability: item.generalAvailability || '',
        colorCode: item.colorCode || '#0284c7',
        isActive: item.isActive ?? true,
      });
    } else if (activeCategory === 'carrier_reps') {
      setFormData({
        name: item.name,
        carrierName: item.carrierName,
        typeOfRepresentative: item.typeOfRepresentative || carrierRepRoles[0] || 'Field Adjuster',
        phone: item.phone || '',
        email: item.email || '',
        company: item.company || '',
        notes: item.notes || '',
      });
    } else if (activeCategory === 'external_actors') {
      setFormData({
        name: item.name,
        typeOfActor: item.typeOfActor || actorRoles[0] || 'Appraiser',
        company: item.company || '',
        phone: item.phone || '',
        email: item.email || '',
        generalAvailability: item.generalAvailability || '',
        notes: item.notes || '',
      });
    } else if (activeCategory === 'carriers') {
      setFormData({ carrierName: item });
    } else if (activeCategory === 'event_types') {
      setFormData({ typeName: item });
    } else if (activeCategory === 'insureds') {
      setFormData({
        name: item.name,
        phone: item.phone || '',
        email: item.email || '',
        generalAvailability: item.generalAvailability || '',
        notes: item.notes || '',
      });
    } else if (activeCategory === 'roles') {
      setFormData({
        roleName: item.name,
        roleGroup: item.roleGroup || activeRoleSubTab,
      });
    }
    setIsModalOpen(true);
  };

  // --------------------------------------------------------------------------
  // SAVE / CREATE / UPDATE HANDLER
  // --------------------------------------------------------------------------
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      if (activeCategory === 'pas') {
        if (!formData.name?.trim()) throw new Error('Public Adjuster Name is required');
        if (editingItem) {
          await schedulingService.updatePublicAdjuster(editingItem.id, {
            name: formData.name.trim(),
            role: formData.role,
            email: formData.email?.trim() || undefined,
            phone: formData.phone?.trim() || undefined,
            generalAvailability: formData.generalAvailability?.trim() || undefined,
            colorCode: formData.colorCode,
            isActive: formData.isActive,
          });
          triggerFeedback(`Public Adjuster "${formData.name}" successfully updated.`);
        } else {
          await schedulingService.createPublicAdjuster({
            name: formData.name.trim(),
            role: formData.role,
            email: formData.email?.trim() || undefined,
            phone: formData.phone?.trim() || undefined,
            generalAvailability: formData.generalAvailability?.trim() || undefined,
            colorCode: formData.colorCode,
          });
          triggerFeedback(`New Public Adjuster "${formData.name}" added.`);
        }
      } else if (activeCategory === 'carrier_reps') {
        if (!formData.name?.trim()) throw new Error('Representative Name is required');
        if (!formData.carrierName?.trim()) throw new Error('Carrier is required');
        if (editingItem) {
          await schedulingService.updateCarrierRep(editingItem.id, {
            name: formData.name.trim(),
            carrierName: formData.carrierName.trim(),
            typeOfRepresentative: formData.typeOfRepresentative,
            phone: formData.phone?.trim() || undefined,
            email: formData.email?.trim() || undefined,
            company: formData.company?.trim() || undefined,
            notes: formData.notes?.trim() || undefined,
          });
          triggerFeedback(`Carrier Representative "${formData.name}" successfully updated.`);
        } else {
          await schedulingService.createCarrierRep({
            name: formData.name.trim(),
            carrierName: formData.carrierName.trim(),
            typeOfRepresentative: formData.typeOfRepresentative,
            phone: formData.phone?.trim() || undefined,
            email: formData.email?.trim() || undefined,
            company: formData.company?.trim() || undefined,
            notes: formData.notes?.trim() || undefined,
          });
          triggerFeedback(`New Carrier Representative "${formData.name}" added.`);
        }
      } else if (activeCategory === 'external_actors') {
        if (!formData.name?.trim()) throw new Error('Actor Name is required');
        if (editingItem) {
          await schedulingService.updateExternalActor(editingItem.id, {
            name: formData.name.trim(),
            typeOfActor: formData.typeOfActor,
            company: formData.company?.trim() || undefined,
            phone: formData.phone?.trim() || undefined,
            email: formData.email?.trim() || undefined,
            generalAvailability: formData.generalAvailability?.trim() || undefined,
            notes: formData.notes?.trim() || undefined,
          });
          triggerFeedback(`External Actor "${formData.name}" successfully updated.`);
        } else {
          await schedulingService.createExternalActor({
            name: formData.name.trim(),
            typeOfActor: formData.typeOfActor,
            company: formData.company?.trim() || undefined,
            phone: formData.phone?.trim() || undefined,
            email: formData.email?.trim() || undefined,
            generalAvailability: formData.generalAvailability?.trim() || undefined,
            notes: formData.notes?.trim() || undefined,
          });
          triggerFeedback(`New External Actor "${formData.name}" added.`);
        }
      } else if (activeCategory === 'carriers') {
        const cName = formData.carrierName?.trim();
        if (!cName) throw new Error('Carrier Name is required');
        if (editingItem) {
          await appSettingsService.updateCarrier(editingItem, cName, updateLinkedRecords);
          triggerFeedback(`Carrier updated to "${cName}".${updateLinkedRecords ? ' All linked claims and reps updated.' : ''}`);
        } else {
          await appSettingsService.addCustomCarrier(cName);
          triggerFeedback(`Carrier "${cName}" added to catalog.`);
        }
      } else if (activeCategory === 'event_types') {
        const tName = formData.typeName?.trim();
        if (!tName) throw new Error('Event Type Name is required');
        if (editingItem) {
          await appSettingsService.updateEventType(editingItem, tName, updateLinkedRecords);
          triggerFeedback(`Event Type updated to "${tName}".${updateLinkedRecords ? ' All linked events updated.' : ''}`);
        } else {
          await appSettingsService.addCustomEventType(tName);
          triggerFeedback(`Event Type "${tName}" added to catalog.`);
        }
      } else if (activeCategory === 'insureds') {
        if (!formData.name?.trim()) throw new Error('Insured Name is required');
        if (editingItem) {
          await schedulingService.updateInsured(editingItem.id, {
            name: formData.name.trim(),
            phone: formData.phone?.trim() || undefined,
            email: formData.email?.trim() || undefined,
            generalAvailability: formData.generalAvailability?.trim() || undefined,
            notes: formData.notes?.trim() || undefined,
          });
          triggerFeedback(`Insured Client "${formData.name}" successfully updated.`);
        } else {
          await schedulingService.createInsured({
            name: formData.name.trim(),
            phone: formData.phone?.trim() || undefined,
            email: formData.email?.trim() || undefined,
            generalAvailability: formData.generalAvailability?.trim() || undefined,
            notes: formData.notes?.trim() || undefined,
          });
          triggerFeedback(`New Insured Client "${formData.name}" added.`);
        }
      } else if (activeCategory === 'roles') {
        const rName = formData.roleName?.trim();
        const rGroup = formData.roleGroup || activeRoleSubTab;
        if (!rName) throw new Error('Role Title is required');

        if (rGroup === 'pa') {
          if (editingItem) {
            await appSettingsService.updatePaRole(editingItem.name || editingItem, rName, updateLinkedRecords);
            triggerFeedback(`PA Role updated to "${rName}".${updateLinkedRecords ? ' Linked Public Adjusters updated.' : ''}`);
          } else {
            await appSettingsService.addCustomPaRole(rName);
            triggerFeedback(`PA Role "${rName}" added to library.`);
          }
        } else if (rGroup === 'carrier_rep') {
          if (editingItem) {
            await appSettingsService.updateCarrierRepRole(editingItem.name || editingItem, rName, updateLinkedRecords);
            triggerFeedback(`Carrier Rep Role updated to "${rName}".${updateLinkedRecords ? ' Linked representatives updated.' : ''}`);
          } else {
            await appSettingsService.addCustomCarrierRepRole(rName);
            triggerFeedback(`Carrier Rep Role "${rName}" added to library.`);
          }
        } else if (rGroup === 'actor') {
          if (editingItem) {
            await appSettingsService.updateActorRole(editingItem.name || editingItem, rName, updateLinkedRecords);
            triggerFeedback(`Specialist Category updated to "${rName}".${updateLinkedRecords ? ' Linked specialists updated.' : ''}`);
          } else {
            await appSettingsService.addCustomActorRole(rName);
            triggerFeedback(`Specialist Category "${rName}" added to library.`);
          }
        }
      }

      setIsModalOpen(false);
      await loadCatalogs();
      await onDataRefresh();
    } catch (err: any) {
      alert(`Error saving record: ${err.message || err}`);
    } finally {
      setLoading(false);
    }
  };

  // --------------------------------------------------------------------------
  // DELETE HANDLERS WITH USAGE SAFEGUARDS
  // --------------------------------------------------------------------------
  const promptDelete = (item: any, type: CatalogCategory) => {
    let count = 0;
    let name = '';
    let id: string | undefined = undefined;

    if (type === 'pas') {
      id = item.id;
      name = item.name;
      count = paUsageMap[item.id] || 0;
    } else if (type === 'carrier_reps') {
      id = item.id;
      name = item.name;
      count = (carrierRepClaimsMap[item.id] || []).length;
    } else if (type === 'external_actors') {
      id = item.id;
      name = item.name;
      count = (externalActorClaimsMap[item.id] || []).length;
    } else if (type === 'carriers') {
      name = item;
      count = carrierUsageMap[item.trim().toLowerCase()] || 0;
    } else if (type === 'event_types') {
      name = item;
      count = eventTypeUsageMap[item.trim().toLowerCase()] || 0;
    } else if (type === 'insureds') {
      id = item.id;
      name = item.name;
      count = insuredUsageMap[item.id] || 0;
    } else if (type === 'roles') {
      name = item.name || item;
      const rGroup = item.roleGroup || activeRoleSubTab;
      if (rGroup === 'pa') {
        count = paRoleUsageMap[name.trim().toLowerCase()] || 0;
      } else if (rGroup === 'carrier_rep') {
        count = carrierRepRoleUsageMap[name.trim().toLowerCase()] || 0;
      } else if (rGroup === 'actor') {
        count = actorRoleUsageMap[name.trim().toLowerCase()] || 0;
      }
      id = rGroup;
    }

    setItemToDelete({ id, name, type, count });
    setIsDeleteModalOpen(true);
  };

  const confirmDelete = async () => {
    if (!itemToDelete) return;
    setLoading(true);

    try {
      if (itemToDelete.type === 'pas' && itemToDelete.id) {
        await schedulingService.deletePublicAdjuster(itemToDelete.id);
        triggerFeedback(`Public Adjuster "${itemToDelete.name}" removed.`);
      } else if (itemToDelete.type === 'carrier_reps' && itemToDelete.id) {
        await schedulingService.deleteCarrierRep(itemToDelete.id);
        triggerFeedback(`Carrier Representative "${itemToDelete.name}" removed.`);
      } else if (itemToDelete.type === 'external_actors' && itemToDelete.id) {
        await schedulingService.deleteExternalActor(itemToDelete.id);
        triggerFeedback(`External Actor "${itemToDelete.name}" removed.`);
      } else if (itemToDelete.type === 'carriers') {
        await appSettingsService.deleteCarrier(itemToDelete.name);
        triggerFeedback(`Carrier "${itemToDelete.name}" removed from catalog.`);
      } else if (itemToDelete.type === 'event_types') {
        await appSettingsService.deleteEventType(itemToDelete.name);
        triggerFeedback(`Event Type "${itemToDelete.name}" removed from catalog.`);
      } else if (itemToDelete.type === 'insureds' && itemToDelete.id) {
        await schedulingService.deleteInsured(itemToDelete.id);
        triggerFeedback(`Insured Client "${itemToDelete.name}" removed.`);
      } else if (itemToDelete.type === 'roles') {
        const rGroup = (itemToDelete.id as 'pa' | 'carrier_rep' | 'actor') || activeRoleSubTab;
        if (rGroup === 'pa') {
          await appSettingsService.deletePaRole(itemToDelete.name);
          triggerFeedback(`PA Role "${itemToDelete.name}" removed from library.`);
        } else if (rGroup === 'carrier_rep') {
          await appSettingsService.deleteCarrierRepRole(itemToDelete.name);
          triggerFeedback(`Carrier Rep Role "${itemToDelete.name}" removed from library.`);
        } else if (rGroup === 'actor') {
          await appSettingsService.deleteActorRole(itemToDelete.name);
          triggerFeedback(`Specialist Category "${itemToDelete.name}" removed from library.`);
        }
      }

      setIsDeleteModalOpen(false);
      setItemToDelete(null);
      await loadCatalogs();
      await onDataRefresh();
    } catch (err: any) {
      alert(`Error deleting record: ${err.message || err}`);
    } finally {
      setLoading(false);
    }
  };

  // Quick PA active toggle (preserving all existing contact fields)
  const togglePaActive = async (pa: PublicAdjuster) => {
    try {
      await schedulingService.updatePublicAdjuster(pa.id, {
        name: pa.name,
        phone: pa.phone || undefined,
        email: pa.email || undefined,
        role: pa.role,
        generalAvailability: pa.generalAvailability || undefined,
        colorCode: pa.colorCode,
        isActive: !pa.isActive,
      });
      triggerFeedback(`PA "${pa.name}" set to ${!pa.isActive ? 'Active' : 'Inactive'}.`);
      await loadCatalogs();
      await onDataRefresh();
    } catch (err: any) {
      alert(`Error toggling status: ${err.message || err}`);
    }
  };

  // Open Merge / Unificar PA modal with smart canonical target pre-selection
  const openMergePaModal = (sourcePa: PublicAdjuster) => {
    setMergeSourcePa(sourcePa);
    const others = pas.filter((p) => p.id !== sourcePa.id);
    const sourceCanonFirst = getPaCanonicalFirst(sourcePa.name);
    const candidates = others
      .map((p) => {
        const sameFirst = getPaCanonicalFirst(p.name) === sourceCanonFirst ? 500 : 0;
        return { pa: p, rank: sameFirst + getPaCanonicalScore(p) };
      })
      .sort((a, b) => b.rank - a.rank);

    setMergeTargetPaId(candidates[0]?.pa.id || '');
  };

  const handleConfirmMergePa = async () => {
    if (!mergeSourcePa || !mergeTargetPaId) return;
    const targetPa = pas.find((p) => p.id === mergeTargetPaId);
    if (!targetPa) return;

    setMergingPa(true);
    try {
      const res = await schedulingService.mergePublicAdjusters(mergeSourcePa.id, mergeTargetPaId);
      setMergeSourcePa(null);
      setMergeTargetPaId('');
      triggerFeedback(
        `PA "${mergeSourcePa.name}" unificado en "${targetPa.name}" (${res.claimsMoved} claims, ${res.eventsMoved} eventos, ${res.participantsMoved} participaciones y ${res.unavailabilitiesMoved} ausencias transferidas).`
      );
      await loadCatalogs();
      await onDataRefresh();
    } catch (err: any) {
      alert(`Error merging Public Adjusters: ${err.message || err}`);
    } finally {
      setMergingPa(false);
    }
  };

  // Reusable collapsible dropdown showing assigned claims on actor cards
  const renderAssignedClaimsDropdown = (
    cardKey: string,
    assignedClaims: Claim[],
    hideInsuredName = false
  ) => {
    if (assignedClaims.length === 0) return null;
    const isExpanded = Boolean(expandedClaimsCards[cardKey]);

    return (
      <div className="mt-3 pt-2.5 border-t border-slate-100">
        <button
          type="button"
          onClick={() => toggleExpandClaims(cardKey)}
          aria-expanded={isExpanded}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-all cursor-pointer ${
            isExpanded
              ? 'bg-tealBrand-50 border-tealBrand-300 text-tealBrand-900 shadow-2xs'
              : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <FolderOpen className="w-3.5 h-3.5 text-maroon-800 shrink-0" />
            <span>
              Ver claims asignados ({assignedClaims.length})
            </span>
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 shrink-0 ${
              isExpanded ? 'rotate-180 text-tealBrand-700' : ''
            }`}
          />
        </button>

        {isExpanded && (
          <div className="mt-2 bg-slate-50/90 border border-slate-200 rounded-xl divide-y divide-slate-200/70 max-h-52 overflow-y-auto shadow-inner">
            {assignedClaims.map((c) => {
              const statusBadge =
                c.status === 'Open'
                  ? 'bg-emerald-100 text-emerald-800'
                  : c.status === 'Appraisal'
                  ? 'bg-amber-100 text-amber-800'
                  : c.status === 'Settled'
                  ? 'bg-tealBrand-100 text-tealBrand-800'
                  : 'bg-slate-200 text-slate-700';

              const Wrapper = onSelectClaim ? 'button' : 'div';
              return (
                <Wrapper
                  key={c.id}
                  {...(onSelectClaim
                    ? {
                        type: 'button' as const,
                        onClick: () => onSelectClaim(c),
                        title: `Abrir claim ${c.claimNumber}`,
                      }
                    : {})}
                  className={`w-full text-left px-2.5 py-2 transition-colors block ${
                    onSelectClaim ? 'hover:bg-white cursor-pointer group' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[11px] text-maroon-800 group-hover:underline truncate">
                      {c.claimNumber}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase ${statusBadge}`}>
                        {c.status || 'Open'}
                      </span>
                      {onSelectClaim && (
                        <ExternalLink className="w-3 h-3 text-slate-400 group-hover:text-maroon-800 transition-colors" />
                      )}
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-700 font-medium truncate mt-0.5">
                    {!hideInsuredName && c.insured?.name ? `${c.insured.name} · ` : ''}
                    <span className="text-slate-600">{c.carrier}</span>
                    {hideInsuredName && c.typeOfLoss ? ` · ${c.typeOfLoss}` : ''}
                  </div>
                  {(c.propertyAddress || c.city) && (
                    <div className="text-[10px] text-slate-500 truncate mt-0.5">
                      {c.propertyAddress}
                      {c.city && !c.propertyAddress?.toLowerCase().includes(c.city.toLowerCase())
                        ? `, ${c.city}`
                        : ''}
                    </div>
                  )}
                </Wrapper>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* ==================================================================== */}
      {/* TOP HEADER & STATS OVERVIEW */}
      {/* ==================================================================== */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 bg-tealBrand-50 border border-tealBrand-200 text-tealBrand-700 rounded-xl">
                <SlidersHorizontal className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-black font-['Montserrat',sans-serif] text-slate-900 tracking-tight">
                  Directory & Master Catalogs
                </h2>
                <p className="text-xs text-slate-500 font-medium">
                  Centralized CRUD management of all internal adjusters, carrier reps, specialists, carriers, and event types without duplication.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto">
            <button
              type="button"
              onClick={loadCatalogs}
              disabled={loading}
              className="p-2 text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-all"
              title="Refresh catalogs"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-maroon-800 to-maroon-900 hover:from-maroon-900 hover:to-black text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>
                {activeCategory === 'pas' && 'Add Public Adjuster'}
                {activeCategory === 'carrier_reps' && 'Add Carrier Rep'}
                {activeCategory === 'external_actors' && 'Add External Specialist'}
                {activeCategory === 'carriers' && 'Add Carrier'}
                {activeCategory === 'event_types' && 'Add Event Type'}
                {activeCategory === 'insureds' && 'Add Insured Client'}
                {activeCategory === 'roles' && 'Add New Role'}
              </span>
            </button>
          </div>
        </div>

        {/* Global Feedback Banner */}
        {actionSuccessMsg && (
          <div className="mt-4 p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold flex items-center gap-2 animate-in fade-in duration-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{actionSuccessMsg}</span>
          </div>
        )}

        {/* Categories Bar / Navigation Pills */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-4 border-t border-slate-100">
          <button
            type="button"
            onClick={() => { setActiveCategory('pas'); setFilterDuplicatesOnly(false); }}
            className={`p-3 rounded-xl border text-left transition-all ${
              activeCategory === 'pas'
                ? 'bg-tealBrand-50/80 border-tealBrand-400 text-tealBrand-900 shadow-xs'
                : 'bg-slate-50/50 border-slate-200 hover:bg-slate-100/70 text-slate-700'
            }`}
          >
            <div className="flex items-center justify-between">
              <Briefcase className="w-4 h-4 text-tealBrand-600" />
              <span className="text-xs font-extrabold px-1.5 py-0.5 rounded-full bg-white border border-slate-200">
                {pas.length}
              </span>
            </div>
            <div className="mt-2 text-xs font-bold font-['Montserrat',sans-serif]">Public Adjusters</div>
            <div className="text-[10px] text-slate-500">{pas.filter(p => p.isActive).length} active PAs</div>
          </button>

          <button
            type="button"
            onClick={() => { setActiveCategory('carrier_reps'); setFilterDuplicatesOnly(false); }}
            className={`p-3 rounded-xl border text-left transition-all ${
              activeCategory === 'carrier_reps'
                ? 'bg-tealBrand-50/80 border-tealBrand-400 text-tealBrand-900 shadow-xs'
                : 'bg-slate-50/50 border-slate-200 hover:bg-slate-100/70 text-slate-700'
            }`}
          >
            <div className="flex items-center justify-between">
              <Shield className="w-4 h-4 text-cyan-600" />
              <span className="text-xs font-extrabold px-1.5 py-0.5 rounded-full bg-white border border-slate-200">
                {carrierReps.length}
              </span>
            </div>
            <div className="mt-2 text-xs font-bold font-['Montserrat',sans-serif]">Carrier Reps</div>
            <div className="text-[10px] text-slate-500">Field & Desk Adjusters</div>
          </button>

          <button
            type="button"
            onClick={() => { setActiveCategory('external_actors'); setFilterDuplicatesOnly(false); }}
            className={`p-3 rounded-xl border text-left transition-all ${
              activeCategory === 'external_actors'
                ? 'bg-tealBrand-50/80 border-tealBrand-400 text-tealBrand-900 shadow-xs'
                : 'bg-slate-50/50 border-slate-200 hover:bg-slate-100/70 text-slate-700'
            }`}
          >
            <div className="flex items-center justify-between">
              <Scale className="w-4 h-4 text-purple-600" />
              <span className="text-xs font-extrabold px-1.5 py-0.5 rounded-full bg-white border border-slate-200">
                {externalActors.length}
              </span>
            </div>
            <div className="mt-2 text-xs font-bold font-['Montserrat',sans-serif]">Appraisers & Umpires</div>
            <div className="text-[10px] text-slate-500">External Specialists</div>
          </button>

          <button
            type="button"
            onClick={() => { setActiveCategory('carriers'); setFilterDuplicatesOnly(false); }}
            className={`p-3 rounded-xl border text-left transition-all ${
              activeCategory === 'carriers'
                ? 'bg-tealBrand-50/80 border-tealBrand-400 text-tealBrand-900 shadow-xs'
                : 'bg-slate-50/50 border-slate-200 hover:bg-slate-100/70 text-slate-700'
            }`}
          >
            <div className="flex items-center justify-between">
              <Building2 className="w-4 h-4 text-amber-600" />
              <span className="text-xs font-extrabold px-1.5 py-0.5 rounded-full bg-white border border-slate-200">
                {carriers.length}
              </span>
            </div>
            <div className="mt-2 text-xs font-bold font-['Montserrat',sans-serif]">Insurance Carriers</div>
            <div className="text-[10px] text-slate-500">{claims.length} claims registered</div>
          </button>

          <button
            type="button"
            onClick={() => { setActiveCategory('event_types'); setFilterDuplicatesOnly(false); }}
            className={`p-3 rounded-xl border text-left transition-all ${
              activeCategory === 'event_types'
                ? 'bg-tealBrand-50/80 border-tealBrand-400 text-tealBrand-900 shadow-xs'
                : 'bg-slate-50/50 border-slate-200 hover:bg-slate-100/70 text-slate-700'
            }`}
          >
            <div className="flex items-center justify-between">
              <CalendarCheck className="w-4 h-4 text-rose-600" />
              <span className="text-xs font-extrabold px-1.5 py-0.5 rounded-full bg-white border border-slate-200">
                {eventTypes.length}
              </span>
            </div>
            <div className="mt-2 text-xs font-bold font-['Montserrat',sans-serif]">Event Types</div>
            <div className="text-[10px] text-slate-500">{events.length} events scheduled</div>
          </button>

          <button
            type="button"
            onClick={() => { setActiveCategory('insureds'); setFilterDuplicatesOnly(false); }}
            className={`p-3 rounded-xl border text-left transition-all ${
              activeCategory === 'insureds'
                ? 'bg-tealBrand-50/80 border-tealBrand-400 text-tealBrand-900 shadow-xs'
                : 'bg-slate-50/50 border-slate-200 hover:bg-slate-100/70 text-slate-700'
            }`}
          >
            <div className="flex items-center justify-between">
              <User className="w-4 h-4 text-emerald-600" />
              <span className="text-xs font-extrabold px-1.5 py-0.5 rounded-full bg-white border border-slate-200">
                {insureds.length}
              </span>
            </div>
            <div className="mt-2 text-xs font-bold font-['Montserrat',sans-serif]">Insured Clients</div>
            <div className="text-[10px] text-slate-500">Policyholders Directory</div>
          </button>

          <button
            type="button"
            onClick={() => { setActiveCategory('roles'); setFilterDuplicatesOnly(false); }}
            className={`p-3 rounded-xl border text-left transition-all ${
              activeCategory === 'roles'
                ? 'bg-tealBrand-50/80 border-tealBrand-400 text-tealBrand-900 shadow-xs'
                : 'bg-slate-50/50 border-slate-200 hover:bg-slate-100/70 text-slate-700'
            }`}
          >
            <div className="flex items-center justify-between">
              <Award className="w-4 h-4 text-indigo-600" />
              <span className="text-xs font-extrabold px-1.5 py-0.5 rounded-full bg-white border border-slate-200">
                {paRoles.length + carrierRepRoles.length + actorRoles.length}
              </span>
            </div>
            <div className="mt-2 text-xs font-bold font-['Montserrat',sans-serif]">Roles & Specialties</div>
            <div className="text-[10px] text-slate-500">PAs, Reps & Experts</div>
          </button>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* TOOLBAR: SEARCH & DUPLICATE CLEANUP SCANNER */}
      {/* ==================================================================== */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder={`Search ${activeCategory.replace('_', ' ')} by name, email, phone...`}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-50 border border-slate-300 rounded-lg pl-9 pr-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-maroon-800 focus:bg-white transition-colors"
          />
        </div>

        {/* Duplicate Cleaner / Quality Assurance Pill */}
        <div className="flex items-center gap-2 w-full sm:w-auto">
          {currentCategoryDuplicates.length > 0 ? (
            <button
              type="button"
              onClick={() => setFilterDuplicatesOnly(!filterDuplicatesOnly)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                filterDuplicatesOnly
                  ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                  : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
              <span>
                {currentCategoryDuplicates.length} Duplicate(s) Found
              </span>
              <span className="text-[10px] underline ml-1">
                {filterDuplicatesOnly ? 'Show All' : 'Inspect'}
              </span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>Clean Catalog: No Duplicates Detected</span>
            </div>
          )}
        </div>
      </div>

      {/* ==================================================================== */}
      {/* CATEGORY 1: PUBLIC ADJUSTERS (PAs) */}
      {/* ==================================================================== */}
      {activeCategory === 'pas' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
          {filteredPas.map((pa) => {
            const assignedClaims = paClaimsMap[pa.id] || [];
            const usageCount = assignedClaims.length;
            const eventCount = paEventUsageMap[pa.id] || 0;
            const isSuspectedDuplicate = duplicatePaIdSet.has(pa.id);
            return (
              <div
                key={pa.id}
                className={`bg-white border rounded-xl p-4 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between ${
                  isSuspectedDuplicate ? 'border-amber-300 ring-1 ring-amber-200/70' : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-4 h-4 rounded-full shrink-0 shadow-xs"
                        style={{ backgroundColor: pa.colorCode || '#0284c7' }}
                      />
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="text-sm font-bold text-slate-900 font-['Montserrat',sans-serif]">
                            {pa.name}
                          </h4>
                          {isSuspectedDuplicate && (
                            <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                              Duplicate?
                            </span>
                          )}
                        </div>
                        <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-tealBrand-700 bg-tealBrand-50 px-2 py-0.5 rounded-full border border-tealBrand-200/60 mt-0.5">
                          {pa.role === 'adjuster' ? 'Public Adjuster' : pa.role === 'senior_adjuster' ? 'Senior Adjuster' : pa.role === 'director' ? 'Managing Director' : pa.role}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => togglePaActive(pa)}
                      className={`text-[10px] font-bold px-2 py-1 rounded-full border transition-all ${
                        pa.isActive
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
                          : 'bg-slate-100 text-slate-500 border-slate-300 hover:bg-slate-200'
                      }`}
                      title="Click to toggle status"
                    >
                      {pa.isActive ? 'Active' : 'Inactive'}
                    </button>
                  </div>

                  <div className="mt-3.5 space-y-1.5 text-xs text-slate-600">
                    {pa.email && (
                      <div className="flex items-center gap-2">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{pa.email}</span>
                      </div>
                    )}
                    {pa.phone && (
                      <div className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{pa.phone}</span>
                      </div>
                    )}
                    {pa.generalAvailability && (
                      <div className="mt-2 text-[11px] bg-slate-50 p-2 rounded-lg border border-slate-200/80 text-slate-700">
                        <span className="font-semibold text-slate-800">Availability / Zone:</span> {pa.generalAvailability}
                      </div>
                    )}

                    {/* Active or Upcoming Absence Badge */}
                    {(() => {
                      const todayStr = new Date().toISOString().split('T')[0];
                      const currentAbs = paUnavailabilities.find(
                        (u) => u.publicAdjusterId === pa.id && u.startDate <= todayStr && u.endDate >= todayStr
                      );
                      const upcomingAbs = paUnavailabilities.find(
                        (u) => u.publicAdjusterId === pa.id && u.startDate > todayStr
                      );

                      if (currentAbs) {
                        const isHourly = currentAbs.isAllDay === false && currentAbs.startTime && currentAbs.endTime;
                        return (
                          <div className="mt-2 text-[11px] bg-amber-50 text-amber-800 border border-amber-300 p-2 rounded-lg flex items-center justify-between gap-1.5 font-semibold">
                            <div className="flex items-center gap-1.5 truncate">
                              <Palmtree className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span className="truncate">
                                <strong>Ausente hoy:</strong> {currentAbs.reason}
                                {isHourly ? (
                                  <span className="ml-1 text-[10px] font-bold text-amber-900 bg-amber-100 px-1 py-0.2 rounded">
                                    ({format12Hour(currentAbs.startTime!)} - {format12Hour(currentAbs.endTime!)})
                                  </span>
                                ) : (
                                  ` (${currentAbs.startDate} → ${currentAbs.endDate})`
                                )}
                              </span>
                            </div>
                            <span className="text-[9px] bg-amber-200 text-amber-900 px-1.5 py-0.5 rounded-full uppercase shrink-0 font-extrabold">
                              {isHourly ? 'Horas' : 'En Curso'}
                            </span>
                          </div>
                        );
                      }

                      if (upcomingAbs) {
                        const isHourly = upcomingAbs.isAllDay === false && upcomingAbs.startTime && upcomingAbs.endTime;
                        return (
                          <div className="mt-2 text-[11px] bg-sky-50 text-sky-800 border border-sky-200 p-2 rounded-lg flex items-center gap-1.5">
                            <Palmtree className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                            <span className="truncate">
                              <strong>Próxima ausencia:</strong> {upcomingAbs.startDate}
                              {isHourly ? (
                                ` (${format12Hour(upcomingAbs.startTime!)} - ${format12Hour(upcomingAbs.endTime!)})`
                              ) : (
                                ` → ${upcomingAbs.endDate}`
                              )}{' '}
                              - {upcomingAbs.reason}
                            </span>
                          </div>
                        );
                      }

                      return null;
                    })()}
                  </div>

                  {renderAssignedClaimsDropdown(`pa_${pa.id}`, assignedClaims)}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 font-medium">
                    <strong>{usageCount}</strong> claim{usageCount === 1 ? '' : 's'}
                    {eventCount > 0 ? ` · ${eventCount} event${eventCount === 1 ? '' : 's'}` : ''}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {/* Merge / Consolidate Duplicate PA Button */}
                    {pas.length > 1 && (
                      <button
                        type="button"
                        onClick={() => openMergePaModal(pa)}
                        className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                          isSuspectedDuplicate
                            ? 'text-indigo-800 hover:text-white bg-indigo-50 hover:bg-indigo-700 border-indigo-300'
                            : 'text-indigo-700 hover:text-indigo-900 bg-indigo-50/70 hover:bg-indigo-100 border-indigo-200'
                        }`}
                        title="Unificar / Fusionar este PA hacia otro PA existente"
                      >
                        <GitMerge className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {/* Time Off / Absence Management Button */}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPaForAbsence(pa);
                        setIsAbsenceModalOpen(true);
                      }}
                      className="p-1.5 text-amber-700 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors"
                      title="Gestionar Ausencias / Bloqueos de Fechas"
                    >
                      <Palmtree className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(pa)}
                      className="p-1.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                      title="Edit PA"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => promptDelete(pa, 'pas')}
                      className="p-1.5 text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors"
                      title="Delete PA"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ==================================================================== */}
      {/* CATEGORY 2: CARRIER REPRESENTATIVES */}
      {/* ==================================================================== */}
      {activeCategory === 'carrier_reps' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
          {filteredReps.map((rep) => {
            const assignedClaims = carrierRepClaimsMap[rep.id] || [];
            return (
              <div
                key={rep.id}
                className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-800 bg-cyan-50 px-2 py-0.5 rounded-full border border-cyan-200 inline-block">
                        {rep.carrierName}
                      </span>
                      <h4 className="text-sm font-bold text-slate-900 font-['Montserrat',sans-serif] mt-1">
                        {rep.name}
                      </h4>
                      <span className="text-xs text-slate-500 font-medium">
                        {rep.typeOfRepresentative} {rep.company ? `(${rep.company})` : ''}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3.5 space-y-1.5 text-xs text-slate-600">
                    {rep.email && (
                      <div className="flex items-center gap-2">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{rep.email}</span>
                      </div>
                    )}
                    {rep.phone && (
                      <div className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{rep.phone}</span>
                      </div>
                    )}
                    {rep.notes && (
                      <div className="mt-2 text-[11px] bg-slate-50 p-2 rounded-lg border border-slate-200/80 text-slate-600">
                        {rep.notes}
                      </div>
                    )}
                  </div>

                  {renderAssignedClaimsDropdown(`rep_${rep.id}`, assignedClaims)}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-1.5">
                  <span className="text-[11px] text-slate-500 font-medium">
                    <strong>{assignedClaims.length}</strong> claim{assignedClaims.length === 1 ? '' : 's'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(rep)}
                      className="p-1.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                      title="Edit Representative"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => promptDelete(rep, 'carrier_reps')}
                      className="p-1.5 text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors"
                      title="Delete Representative"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ==================================================================== */}
      {/* CATEGORY 3: EXTERNAL ACTORS (APPRAISERS & UMPIRES) */}
      {/* ==================================================================== */}
      {activeCategory === 'external_actors' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
          {filteredActors.map((actor) => {
            const assignedClaims = externalActorClaimsMap[actor.id] || [];
            return (
              <div
                key={actor.id}
                className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-purple-800 bg-purple-50 px-2 py-0.5 rounded-full border border-purple-200 inline-block">
                        {actor.typeOfActor}
                      </span>
                      <h4 className="text-sm font-bold text-slate-900 font-['Montserrat',sans-serif] mt-1">
                        {actor.name}
                      </h4>
                      {actor.company && (
                        <span className="text-xs text-slate-500 font-medium">{actor.company}</span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3.5 space-y-1.5 text-xs text-slate-600">
                    {actor.email && (
                      <div className="flex items-center gap-2">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{actor.email}</span>
                      </div>
                    )}
                    {actor.phone && (
                      <div className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{actor.phone}</span>
                      </div>
                    )}
                    {actor.generalAvailability && (
                      <div className="mt-2 text-[11px] bg-slate-50 p-2 rounded-lg border border-slate-200/80 text-slate-700">
                        <span className="font-semibold text-slate-800">Coverage:</span> {actor.generalAvailability}
                      </div>
                    )}
                  </div>

                  {renderAssignedClaimsDropdown(`ext_${actor.id}`, assignedClaims)}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-1.5">
                  <span className="text-[11px] text-slate-500 font-medium">
                    <strong>{assignedClaims.length}</strong> claim{assignedClaims.length === 1 ? '' : 's'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(actor)}
                      className="p-1.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                      title="Edit Actor"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => promptDelete(actor, 'external_actors')}
                      className="p-1.5 text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors"
                      title="Delete Actor"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ==================================================================== */}
      {/* CATEGORY 4: INSURANCE CARRIERS */}
      {/* ==================================================================== */}
      {activeCategory === 'carriers' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="divide-y divide-slate-100">
            {filteredCarriers.map((carrierName, idx) => {
              const count = carrierUsageMap[carrierName.trim().toLowerCase()] || 0;
              const hasDup = (duplicateCarriers.filter(c => c.trim().toLowerCase() === carrierName.trim().toLowerCase()).length) > 1;

              return (
                <div
                  key={`${carrierName}-${idx}`}
                  className="p-4 flex items-center justify-between hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0 font-bold text-xs">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 font-['Montserrat',sans-serif]">
                          {carrierName}
                        </span>
                        {hasDup && (
                          <span className="text-[10px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-bold border border-amber-300">
                            Duplicate Case
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-slate-500 font-medium">
                        Used in <strong>{count}</strong> registered claim{count === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(carrierName)}
                      className="p-2 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                      title="Rename Carrier"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => promptDelete(carrierName, 'carriers')}
                      className="p-2 text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors"
                      title="Delete Carrier"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* CATEGORY 5: EVENT TYPES */}
      {/* ==================================================================== */}
      {activeCategory === 'event_types' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="divide-y divide-slate-100">
            {filteredEventTypes.map((typeName, idx) => {
              const count = eventTypeUsageMap[typeName.trim().toLowerCase()] || 0;
              const hasDup = (duplicateEventTypes.filter(t => t.trim().toLowerCase() === typeName.trim().toLowerCase()).length) > 1;

              return (
                <div
                  key={`${typeName}-${idx}`}
                  className="p-4 flex items-center justify-between hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-700 shrink-0 font-bold text-xs">
                      <CalendarCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 font-['Montserrat',sans-serif]">
                          {typeName}
                        </span>
                        {hasDup && (
                          <span className="text-[10px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-bold border border-amber-300">
                            Duplicate Case
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-slate-500 font-medium">
                        Used in <strong>{count}</strong> active/completed event{count === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(typeName)}
                      className="p-2 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                      title="Rename Event Type"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => promptDelete(typeName, 'event_types')}
                      className="p-2 text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors"
                      title="Delete Event Type"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* CATEGORY 6: INSURED CLIENTS */}
      {/* ==================================================================== */}
      {activeCategory === 'insureds' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
          {filteredInsureds.map((insured) => {
            const assignedClaims = insuredClaimsMap[insured.id] || [];
            const count = assignedClaims.length;
            return (
              <div
                key={insured.id}
                className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 font-['Montserrat',sans-serif]">
                        {insured.name}
                      </h4>
                      <span className="text-[10px] text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 font-semibold inline-block mt-0.5">
                        Policyholder
                      </span>
                    </div>
                  </div>

                  <div className="mt-3.5 space-y-1.5 text-xs text-slate-600">
                    {insured.email && (
                      <div className="flex items-center gap-2">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{insured.email}</span>
                      </div>
                    )}
                    {insured.phone && (
                      <div className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{insured.phone}</span>
                      </div>
                    )}
                    {insured.generalAvailability && (
                      <div className="mt-2 text-[11px] bg-slate-50 p-2 rounded-lg border border-slate-200/80 text-slate-700">
                        <span className="font-semibold text-slate-800">Preferred Hours:</span> {insured.generalAvailability}
                      </div>
                    )}
                  </div>

                  {renderAssignedClaimsDropdown(`ins_${insured.id}`, assignedClaims, true)}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 font-medium">
                    Associated to <strong>{count}</strong> claim{count === 1 ? '' : 's'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(insured)}
                      className="p-1.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                      title="Edit Insured"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => promptDelete(insured, 'insureds')}
                      className="p-1.5 text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors"
                      title="Delete Insured"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ==================================================================== */}
      {/* CATEGORY 7: ROLES & SPECIALTIES LIBRARY */}
      {/* ==================================================================== */}
      {activeCategory === 'roles' && (
        <div className="space-y-4">
          {/* Sub-Tabs: PA Roles | Carrier Rep Roles | Specialist Roles */}
          <div className="flex items-center gap-2 bg-slate-100 p-1.5 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setActiveRoleSubTab('pa')}
              className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeRoleSubTab === 'pa'
                  ? 'bg-white text-tealBrand-900 shadow-xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Briefcase className="w-3.5 h-3.5 text-tealBrand-600" />
              <span>PA & Team Roles ({paRoles.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveRoleSubTab('carrier_rep')}
              className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeRoleSubTab === 'carrier_rep'
                  ? 'bg-white text-cyan-900 shadow-xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Shield className="w-3.5 h-3.5 text-cyan-600" />
              <span>Carrier Rep Roles ({carrierRepRoles.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveRoleSubTab('actor')}
              className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeRoleSubTab === 'actor'
                  ? 'bg-white text-purple-900 shadow-xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Scale className="w-3.5 h-3.5 text-purple-600" />
              <span>Specialist Categories ({actorRoles.length})</span>
            </button>
          </div>

          {/* Roles Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredRoles.map((roleItem) => (
              <div
                key={roleItem.name}
                className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border inline-block ${
                        roleItem.roleGroup === 'pa'
                          ? 'bg-tealBrand-50 text-tealBrand-800 border-tealBrand-200'
                          : roleItem.roleGroup === 'carrier_rep'
                          ? 'bg-cyan-50 text-cyan-800 border-cyan-200'
                          : 'bg-purple-50 text-purple-800 border-purple-200'
                      }`}>
                        {roleItem.roleGroup === 'pa' ? 'Internal Team' : roleItem.roleGroup === 'carrier_rep' ? 'Carrier Representative' : 'Specialist / Expert'}
                      </span>
                      <h4 className="text-sm font-bold text-slate-900 font-['Montserrat',sans-serif] mt-1.5">
                        {roleItem.name}
                      </h4>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                    roleItem.count > 0 ? 'bg-slate-100 text-slate-700' : 'bg-emerald-50 text-emerald-700'
                  }`}>
                    {roleItem.count > 0 ? `${roleItem.count} Assigned` : 'Unassigned'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(roleItem)}
                      className="p-1.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                      title="Rename Role"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => promptDelete(roleItem, 'roles')}
                      className="p-1.5 text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                      title="Delete Role"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: CREATE / EDIT RECORD */}
      {/* ==================================================================== */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-white rounded-xl border border-slate-200 text-maroon-800">
                  {editingItem ? <Pencil className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 font-['Montserrat',sans-serif]">
                    {editingItem ? 'Edit Entry' : 'Create New Entry'}
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Catalog: {activeCategory.replace('_', ' ').toUpperCase()}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-200/50 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleSave} className="p-6 space-y-4 overflow-y-auto flex-1">
              {/* Live Duplicate Warning */}
              {liveDuplicateWarning && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs font-semibold flex items-start gap-2 animate-in fade-in">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{liveDuplicateWarning}</span>
                </div>
              )}

              {/* 1. PUBLIC ADJUSTERS FORM */}
              {activeCategory === 'pas' && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. John Doe, PA"
                      value={formData.name || ''}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                          Role
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const newR = prompt('Enter new Public Adjuster role or title:');
                            if (newR && newR.trim()) {
                              appSettingsService.addCustomPaRole(newR.trim()).then(updated => {
                                setPaRoles(updated);
                                setFormData({ ...formData, role: newR.trim() });
                              });
                            }
                          }}
                          className="text-[11px] font-semibold text-maroon-800 hover:text-maroon-900 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          + New Role
                        </button>
                      </div>
                      <select
                        value={formData.role || (paRoles[0] || 'Public Adjuster')}
                        onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                      >
                        {paRoles.map(r => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                        {formData.role && !paRoles.includes(formData.role) && (
                          <option value={formData.role}>{formatPaRole(formData.role)}</option>
                        )}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Badge Color
                      </label>
                      <div className="flex items-center gap-1.5 flex-wrap pt-1">
                        {PRESET_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setFormData({ ...formData, colorCode: c })}
                            className={`w-6 h-6 rounded-full border-2 transition-transform ${
                              formData.colorCode === c ? 'scale-125 border-slate-900' : 'border-white hover:scale-110'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Email Address
                      </label>
                      <input
                        type="email"
                        placeholder="pa@ipadjustinggroup.com"
                        value={formData.email || ''}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Direct Phone
                      </label>
                      <input
                        type="tel"
                        placeholder="(772) 000-0000"
                        value={formData.phone || ''}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Coverage & General Availability
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Miami-Dade & Broward, Mon-Fri mornings"
                      value={formData.generalAvailability || ''}
                      onChange={(e) => setFormData({ ...formData, generalAvailability: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                    />
                  </div>

                  {editingItem && (
                    <div className="pt-2">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formData.isActive ?? true}
                          onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                          className="w-4 h-4 text-tealBrand-600 rounded border-slate-300 focus:ring-tealBrand-500"
                        />
                        <span className="text-xs font-bold text-slate-700">Active Public Adjuster</span>
                      </label>
                    </div>
                  )}
                </>
              )}

              {/* 2. CARRIER REPRESENTATIVE FORM */}
              {activeCategory === 'carrier_reps' && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Insurance Carrier *
                    </label>
                    <select
                      value={formData.carrierName || ''}
                      onChange={(e) => setFormData({ ...formData, carrierName: e.target.value })}
                      required
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                    >
                      {carriers.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Representative Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Robert Smith"
                      value={formData.name || ''}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                          Type of Rep
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const newR = prompt('Enter new Carrier Representative role/type:');
                            if (newR && newR.trim()) {
                              appSettingsService.addCustomCarrierRepRole(newR.trim()).then(updated => {
                                setCarrierRepRoles(updated);
                                setFormData({ ...formData, typeOfRepresentative: newR.trim() });
                              });
                            }
                          }}
                          className="text-[11px] font-semibold text-maroon-800 hover:text-maroon-900 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          + New Role
                        </button>
                      </div>
                      <select
                        value={formData.typeOfRepresentative || (carrierRepRoles[0] || 'Field Adjuster')}
                        onChange={(e) => setFormData({ ...formData, typeOfRepresentative: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                      >
                        {carrierRepRoles.map(t => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                        {formData.typeOfRepresentative && !carrierRepRoles.includes(formData.typeOfRepresentative) && (
                          <option value={formData.typeOfRepresentative}>{formData.typeOfRepresentative}</option>
                        )}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Independent Firm (If applicable)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Sedgwick, Crawford"
                        value={formData.company || ''}
                        onChange={(e) => setFormData({ ...formData, company: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Phone
                      </label>
                      <input
                        type="tel"
                        placeholder="(000) 000-0000"
                        value={formData.phone || ''}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Email
                      </label>
                      <input
                        type="email"
                        placeholder="adjuster@carrier.com"
                        value={formData.email || ''}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Notes
                    </label>
                    <textarea
                      rows={2}
                      placeholder="Special instructions or contact preferences..."
                      value={formData.notes || ''}
                      onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                    />
                  </div>
                </>
              )}

              {/* 3. EXTERNAL ACTORS FORM */}
              {activeCategory === 'external_actors' && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Specialist Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. David Williams"
                      value={formData.name || ''}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                          Category / Role
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const newR = prompt('Enter new Specialist category or role:');
                            if (newR && newR.trim()) {
                              appSettingsService.addCustomActorRole(newR.trim()).then(updated => {
                                setActorRoles(updated);
                                setFormData({ ...formData, typeOfActor: newR.trim() });
                              });
                            }
                          }}
                          className="text-[11px] font-semibold text-maroon-800 hover:text-maroon-900 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          + New Category
                        </button>
                      </div>
                      <select
                        value={formData.typeOfActor || (actorRoles[0] || 'Appraiser')}
                        onChange={(e) => setFormData({ ...formData, typeOfActor: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                      >
                        {actorRoles.map(t => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                        {formData.typeOfActor && !actorRoles.includes(formData.typeOfActor) && (
                          <option value={formData.typeOfActor}>{formData.typeOfActor}</option>
                        )}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Company / Firm Name
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Precision Appraisal Services"
                        value={formData.company || ''}
                        onChange={(e) => setFormData({ ...formData, company: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Phone
                      </label>
                      <input
                        type="tel"
                        placeholder="(000) 000-0000"
                        value={formData.phone || ''}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Email
                      </label>
                      <input
                        type="email"
                        placeholder="expert@company.com"
                        value={formData.email || ''}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Coverage & Service Territory
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Palm Beach, St. Lucie, Martin County"
                      value={formData.generalAvailability || ''}
                      onChange={(e) => setFormData({ ...formData, generalAvailability: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                    />
                  </div>
                </>
              )}

              {/* 4. CARRIERS FORM */}
              {activeCategory === 'carriers' && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Carrier Official Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Citizens Property Insurance"
                      value={formData.carrierName || ''}
                      onChange={(e) => setFormData({ ...formData, carrierName: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                    />
                  </div>

                  {editingItem && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={updateLinkedRecords}
                          onChange={(e) => setUpdateLinkedRecords(e.target.checked)}
                          className="w-4 h-4 text-maroon-800 rounded border-slate-300 mt-0.5"
                        />
                        <div className="text-xs text-slate-700">
                          <strong className="text-slate-900">Synchronize all linked claims and representatives</strong>
                          <p className="text-slate-500 mt-0.5">
                            Automatically updates existing claims registered with "{editingItem}" to "{formData.carrierName || editingItem}".
                          </p>
                        </div>
                      </label>
                    </div>
                  )}
                </>
              )}

              {/* 5. EVENT TYPES FORM */}
              {activeCategory === 'event_types' && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Event Type Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Appraisal Meeting, Re-Inspection..."
                      value={formData.typeName || ''}
                      onChange={(e) => setFormData({ ...formData, typeName: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                    />
                  </div>

                  {editingItem && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={updateLinkedRecords}
                          onChange={(e) => setUpdateLinkedRecords(e.target.checked)}
                          className="w-4 h-4 text-maroon-800 rounded border-slate-300 mt-0.5"
                        />
                        <div className="text-xs text-slate-700">
                          <strong className="text-slate-900">Synchronize all scheduled events</strong>
                          <p className="text-slate-500 mt-0.5">
                            Automatically updates existing events registered with "{editingItem}" to "{formData.typeName || editingItem}".
                          </p>
                        </div>
                      </label>
                    </div>
                  )}
                </>
              )}

              {/* 6. INSUREDS FORM */}
              {activeCategory === 'insureds' && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Insured Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Maria Gonzalez"
                      value={formData.name || ''}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Phone Number
                      </label>
                      <input
                        type="tel"
                        placeholder="(000) 000-0000"
                        value={formData.phone || ''}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Email Address
                      </label>
                      <input
                        type="email"
                        placeholder="client@gmail.com"
                        value={formData.email || ''}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Schedule Availability
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Saturdays only or weekdays after 3:00 PM"
                      value={formData.generalAvailability || ''}
                      onChange={(e) => setFormData({ ...formData, generalAvailability: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                    />
                  </div>
                </>
              )}

              {/* 7. ROLES & SPECIALTIES FORM */}
              {activeCategory === 'roles' && (
                <>
                  {!editingItem && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                        Role Group
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, roleGroup: 'pa' })}
                          className={`px-3 py-2 text-xs font-semibold rounded-xl border transition-all text-center ${
                            (formData.roleGroup || activeRoleSubTab) === 'pa'
                              ? 'bg-maroon-800 text-white border-maroon-800 shadow-xs'
                              : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          PA & Team
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, roleGroup: 'carrier_rep' })}
                          className={`px-3 py-2 text-xs font-semibold rounded-xl border transition-all text-center ${
                            (formData.roleGroup || activeRoleSubTab) === 'carrier_rep'
                              ? 'bg-maroon-800 text-white border-maroon-800 shadow-xs'
                              : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          Carrier Rep
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, roleGroup: 'actor' })}
                          className={`px-3 py-2 text-xs font-semibold rounded-xl border transition-all text-center ${
                            (formData.roleGroup || activeRoleSubTab) === 'actor'
                              ? 'bg-maroon-800 text-white border-maroon-800 shadow-xs'
                              : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          Specialist
                        </button>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Role Title / Designation *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={
                        (formData.roleGroup || activeRoleSubTab) === 'pa'
                          ? 'e.g. Apprentice / Assistant, Senior PA...'
                          : (formData.roleGroup || activeRoleSubTab) === 'carrier_rep'
                          ? 'e.g. Desk Adjuster, Team Lead...'
                          : 'e.g. Structural Engineer, Leak Detection...'
                      }
                      value={formData.roleName || ''}
                      onChange={(e) => setFormData({ ...formData, roleName: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:border-maroon-800"
                    />
                  </div>

                  {editingItem && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={updateLinkedRecords}
                          onChange={(e) => setUpdateLinkedRecords(e.target.checked)}
                          className="mt-0.5 rounded border-amber-300 text-maroon-800 focus:ring-maroon-800"
                        />
                        <div className="text-xs">
                          <span className="font-bold text-amber-900 block">
                            Cascade update to currently assigned members
                          </span>
                          <span className="text-amber-700 block mt-0.5">
                            Automatically rename this role across all active members ({editingItem.count || 0} assigned)
                          </span>
                        </div>
                      </label>
                    </div>
                  )}
                </>
              )}

              {/* Submit Buttons */}
              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2 text-xs font-bold text-white bg-maroon-800 hover:bg-maroon-900 rounded-xl shadow-xs transition-colors cursor-pointer"
                >
                  {loading ? 'Saving...' : editingItem ? 'Save Changes' : 'Create Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: DELETE CONFIRMATION & SAFETY WARNING */}
      {/* ==================================================================== */}
      {isDeleteModalOpen && itemToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-rose-100 text-rose-700 rounded-2xl">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 font-['Montserrat',sans-serif]">
                  Confirm Deletion
                </h3>
                <p className="text-xs text-slate-500">
                  Item: <strong className="text-slate-800">{itemToDelete.name}</strong>
                </p>
              </div>
            </div>

            {itemToDelete.count && itemToDelete.count > 0 ? (
              <div className="bg-amber-50 border border-amber-300 rounded-xl p-3.5 text-xs text-amber-900 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  Active references detected
                </div>
                <p>
                  This entry is currently associated with <strong>{itemToDelete.count}</strong> registered record(s) in the system.
                  Deleting it will keep historical data intact, but it will no longer be available in pickers.
                </p>
                {itemToDelete.type === 'pas' && (
                  <p className="font-semibold text-amber-950 pt-1">
                    💡 Consejo: Si este PA es un duplicado, usa el botón de <strong>Unificar (Merge)</strong> en vez de Eliminar para transferir sus claims y eventos al PA correcto.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-600 leading-relaxed">
                Are you sure you want to delete this record from the catalog? This action cannot be undone.
              </p>
            )}

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => { setIsDeleteModalOpen(false); setItemToDelete(null); }}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
              >
                Keep Record
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={loading}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                {loading ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: MERGE / UNIFICAR DUPLICATE PUBLIC ADJUSTER */}
      {/* ==================================================================== */}
      {mergeSourcePa && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-indigo-100 text-indigo-700 rounded-xl shrink-0">
                  <GitMerge className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 font-['Montserrat',sans-serif]">
                    Unificar Public Adjuster Duplicado
                  </h3>
                  <p className="text-xs text-slate-500">
                    Reasigna todos los claims, eventos y ausencias hacia el PA principal y elimina el duplicado.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setMergeSourcePa(null); setMergeTargetPaId(''); }}
                disabled={mergingPa}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Source PA Card */}
            <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3.5 text-xs space-y-1">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-700 block">
                PA Duplicado a Eliminar (Origen):
              </span>
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm text-slate-900">{mergeSourcePa.name}</strong>
                <span className="text-[11px] font-semibold text-rose-800 bg-rose-100 px-2 py-0.5 rounded-full">
                  {paUsageMap[mergeSourcePa.id] || 0} claims · {paEventUsageMap[mergeSourcePa.id] || 0} eventos
                </span>
              </div>
              <p className="text-[11px] text-slate-600">
                {mergeSourcePa.email || 'Sin email'} · {mergeSourcePa.phone || 'Sin teléfono'}
              </p>
            </div>

            <div className="flex justify-center text-indigo-600">
              <ArrowRight className="w-5 h-5 rotate-90" />
            </div>

            {/* Target PA Selector */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                PA Principal que se Conservará (Destino) *
              </label>
              <select
                value={mergeTargetPaId}
                onChange={(e) => setMergeTargetPaId(e.target.value)}
                disabled={mergingPa}
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-xs text-slate-900 font-semibold focus:outline-none focus:border-indigo-700 cursor-pointer"
              >
                <option value="">-- Selecciona el PA correcto --</option>
                {pas
                  .filter((p) => p.id !== mergeSourcePa.id)
                  .sort((a, b) => getPaCanonicalScore(b) - getPaCanonicalScore(a))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatPaRole(p.role)})
                      {p.email ? ` · ${p.email}` : ' · [Sin email]'}
                      {p.isActive === false ? ' [Inactivo]' : ''}
                    </option>
                  ))}
              </select>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[11px] text-amber-900">
              <strong>Acción segura:</strong> Todos los claims, eventos, participantes y ausencias asociados a{' '}
              <strong>{mergeSourcePa.name}</strong> se moverán automáticamente al PA seleccionado, y luego el registro duplicado será eliminado.
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => { setMergeSourcePa(null); setMergeTargetPaId(''); }}
                disabled={mergingPa}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmMergePa}
                disabled={mergingPa || !mergeTargetPaId}
                className="px-4 py-2 text-xs font-bold text-white bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 rounded-xl shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <GitMerge className="w-3.5 h-3.5" />
                <span>{mergingPa ? 'Unificando...' : 'Confirmar Unificación'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PA Absence & Time Off Modal */}
      <PaAbsenceModal
        isOpen={isAbsenceModalOpen}
        onClose={() => {
          setIsAbsenceModalOpen(false);
          setSelectedPaForAbsence(null);
        }}
        pa={selectedPaForAbsence}
        onChanged={loadCatalogs}
      />
    </div>
  );
}
