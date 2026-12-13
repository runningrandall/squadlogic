import { z } from 'zod';
import type { SessionPlan } from './practice-event.js';

export const PracticeTemplateCategorySchema = z.enum([
  'skills_fundamentals',
  'climbing_shifting',
  'descending_braking',
  'cornering_switchbacks',
  'race_prep',
  'endurance_trail',
  'trail_work',
]);
export type PracticeTemplateCategory = z.infer<typeof PracticeTemplateCategorySchema>;

export const PracticeTemplateSkillLevelSchema = z.enum([
  'all',
  'beginner',
  'intermediate',
  'advanced',
]);
export type PracticeTemplateSkillLevel = z.infer<typeof PracticeTemplateSkillLevelSchema>;

export const PracticeDrillSchema = z.object({
  name: z.string().min(1).max(160),
  durationMinutes: z.number().int().min(1).max(240),
  focus: z.string().min(1).max(500),
  coachingCues: z.array(z.string().min(1).max(240)).min(1).max(10),
});
export type PracticeDrill = z.output<typeof PracticeDrillSchema>;

export interface PracticeTemplate {
  organizationId: string;
  templateId: string;
  title: string;
  category: PracticeTemplateCategory;
  skillLevel: PracticeTemplateSkillLevel;
  durationMinutes: number;
  summary: string;
  equipmentNeeded: string[];
  drills: PracticeDrill[];
  safetyNotes?: string | null;
  createdBy: string;
  isBuiltIn: boolean;
  createdAt: string;
  updatedAt: string;
}

export const CreatePracticeTemplateSchema = z.object({
  title: z.string().min(1).max(200),
  category: PracticeTemplateCategorySchema,
  skillLevel: PracticeTemplateSkillLevelSchema.default('all'),
  durationMinutes: z.number().int().min(10).max(360),
  summary: z.string().min(1).max(1000),
  equipmentNeeded: z.array(z.string().min(1).max(120)).max(30).default([]),
  drills: z.array(PracticeDrillSchema).min(1).max(20),
  safetyNotes: z.string().max(1000).optional(),
});
export type CreatePracticeTemplateDto = z.output<typeof CreatePracticeTemplateSchema>;

export const ClonePracticeTemplateSchema = z.object({
  cloneFromTemplateId: z.string().min(1).max(160),
  title: z.string().min(1).max(200).optional(),
  category: PracticeTemplateCategorySchema.optional(),
  skillLevel: PracticeTemplateSkillLevelSchema.optional(),
  durationMinutes: z.number().int().min(10).max(360).optional(),
  summary: z.string().min(1).max(1000).optional(),
  equipmentNeeded: z.array(z.string().min(1).max(120)).max(30).optional(),
  drills: z.array(PracticeDrillSchema).min(1).max(20).optional(),
  safetyNotes: z.string().max(1000).optional(),
});
export type ClonePracticeTemplateDto = z.output<typeof ClonePracticeTemplateSchema>;

export const UpdatePracticeTemplateSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  category: PracticeTemplateCategorySchema.optional(),
  skillLevel: PracticeTemplateSkillLevelSchema.optional(),
  durationMinutes: z.number().int().min(10).max(360).optional(),
  summary: z.string().min(1).max(1000).optional(),
  equipmentNeeded: z.array(z.string().min(1).max(120)).max(30).optional(),
  drills: z.array(PracticeDrillSchema).min(1).max(20).optional(),
  safetyNotes: z.string().max(1000).optional(),
});
export type UpdatePracticeTemplateDto = z.infer<typeof UpdatePracticeTemplateSchema>;

export const ListPracticeTemplatesQuerySchema = z.object({
  category: PracticeTemplateCategorySchema.optional(),
  skillLevel: PracticeTemplateSkillLevelSchema.optional(),
});
export type ListPracticeTemplatesQuery = z.infer<typeof ListPracticeTemplatesQuerySchema>;

export const ApplyTemplateToEventSchema = z.object({
  templateId: z.string().min(1).max(160),
});
export type ApplyTemplateToEventDto = z.infer<typeof ApplyTemplateToEventSchema>;

export const TurnoutForecastQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(21),
});
export type TurnoutForecastQuery = z.output<typeof TurnoutForecastQuerySchema>;

const BUILT_IN_TIMESTAMP = '2026-01-01T00:00:00.000Z';

export const BUILT_IN_NICA_TEMPLATES: readonly PracticeTemplate[] = [
  {
    organizationId: 'NICA_BUILT_IN',
    templateId: 'nica-neutral-ready',
    title: 'Neutral/Ready Position & Bike-Body Separation',
    category: 'skills_fundamentals',
    skillLevel: 'beginner',
    durationMinutes: 75,
    summary:
      'Foundational NICA On-the-Bike Skills progression establishing balanced standing posture, independent bike movement, and confident trail control.',
    equipmentNeeded: [
      '12–16 flat field cones',
      'ABCDE safety check cards',
      'First-aid kit & spare tubes',
      'Whistle',
    ],
    drills: [
      {
        name: 'ABCDE Bike Check & Easy Spin Warmup',
        durationMinutes: 10,
        focus: 'Verify Air, Brakes, Chain, Derailleur/Drops, and Everything Else before rolling out.',
        coachingCues: [
          'Two fingers under helmet chinstrap, level visor',
          'One index finger covering each brake lever',
          'Check tire pressure and quick-release / thru-axle tightness',
        ],
      },
      {
        name: 'Neutral to Ready Position Progression',
        durationMinutes: 20,
        focus: 'Transition smoothly from relaxed neutral coasting into an athletic ready stance.',
        coachingCues: [
          'Level pedals with heavy feet and light hands',
          'Hinge at the hips, chin centered over stem',
          'Bend elbows wide ("chicken wings") and keep eyes 10–15 ft ahead',
        ],
      },
      {
        name: 'Bike-Body Separation & Side-to-Side Lean',
        durationMinutes: 25,
        focus: 'Move the bike laterally underneath a centered torso without shifting upper-body weight off balance.',
        coachingCues: [
          'Keep belly button centered over the bottom bracket',
          'Extend inside arm while bending outside elbow to lean the bike',
          'Stay tall in neutral first, then repeat from ready position',
        ],
      },
      {
        name: 'Slalom Cone Course & Singletrack Application',
        durationMinutes: 20,
        focus: 'Link bike-body separation through progressive cone spacing and finish on smooth flow trail.',
        coachingCues: [
          'Look two cones ahead, never down at the front tire',
          'Let the bike lean beneath you through every gate',
          'Maintain two-bike-length spacing between riders on trail',
        ],
      },
    ],
    safetyNotes:
      "Conduct grass/gravel cone drills away from parking lot vehicle lanes. Enforce the Two-Adult Rule and the team's configured rider-to-leader ratio before rolling onto singletrack.",
    createdBy: 'NICA Starter Library',
    isBuiltIn: true,
    createdAt: BUILT_IN_TIMESTAMP,
    updatedAt: BUILT_IN_TIMESTAMP,
  },
  {
    organizationId: 'NICA_BUILT_IN',
    templateId: 'nica-braking-cornering',
    title: 'Braking & Cornering Mechanics',
    category: 'descending_braking',
    skillLevel: 'all',
    durationMinutes: 90,
    summary:
      'Controlled one-finger braking modulation paired with outside-foot-down flat and bermed cornering technique.',
    equipmentNeeded: [
      '20 agility cones (for braking box and cornering arcs)',
      'Chalk or rope for stop lines',
      'First-aid kit & multi-tool',
    ],
    drills: [
      {
        name: 'Warmup & One-Finger Brake Modulation Box',
        durationMinutes: 15,
        focus: 'Build progressive front and rear braking feel without locking wheels or skidding.',
        coachingCues: [
          'Single index finger on the outer hook of each brake lever',
          'Squeeze progressively like a sponge—never grab',
          'Practice front-only, rear-only, then balanced 70/30 stops',
        ],
      },
      {
        name: 'Controlled Emergency Stops & Body Brace',
        durationMinutes: 20,
        focus: 'Counter deceleration forces by dropping heels and shifting hips back behind the saddle.',
        coachingCues: [
          'Drop heels to brace against the pedals',
          'Shift hips back and low before squeezing both levers',
          'Stop cleanly inside the cone box with zero rear-wheel skid',
        ],
      },
      {
        name: 'Outside-Foot-Down Flat & Berm Cornering',
        durationMinutes: 30,
        focus: 'Generate tire grip through flat dirt turns by weighting the outside pedal and leaning the bike.',
        coachingCues: [
          'Complete all braking BEFORE entering the turn',
          'Drop outside foot to 6 o’clock and drive weight through the heel',
          'Point hips and eyes through the corner exit',
        ],
      },
      {
        name: 'Trail Descent Rhythm & Debrief',
        durationMinutes: 25,
        focus: 'Apply braking-before-turns and cornering posture on a rolling downhill trail loop.',
        coachingCues: [
          'Give 3–4 bike lengths of spacing on descents',
          'Stay off brakes through the apex; accelerate smoothly on exit',
          'Regroup at every trail junction and confirm sweep leader arrival',
        ],
      },
    ],
    safetyNotes:
      'Check brake pad wear and rotor rub during ABCDE check. Start braking drills at moderate speed on grippy dirt before progressing to loose gravel.',
    createdBy: 'NICA Starter Library',
    isBuiltIn: true,
    createdAt: BUILT_IN_TIMESTAMP,
    updatedAt: BUILT_IN_TIMESTAMP,
  },
  {
    organizationId: 'NICA_BUILT_IN',
    templateId: 'nica-climbing-shifting',
    title: 'Climbing Traction & Shifting Cadence',
    category: 'climbing_shifting',
    skillLevel: 'all',
    durationMinutes: 80,
    summary:
      'Anticipatory shifting, smooth cadence control, and weight distribution to maintain rear-wheel traction and front-wheel steerability on steep climbs.',
    equipmentNeeded: [
      '6 marker cones for shift zones',
      'Chain lube & quick-links',
      'First-aid kit',
    ],
    drills: [
      {
        name: 'Cadence Spin-Up & Pre-Shift Rhythm Warmup',
        durationMinutes: 15,
        focus: 'Teach riders to anticipate terrain changes and shift under light pedal load.',
        coachingCues: [
          'Shift BEFORE the climb pitches up, not mid-grind',
          'Soft-pedal for half a revolution as the chain moves across cogs',
          'Target a smooth 80–90 RPM seated cadence',
        ],
      },
      {
        name: 'Seated Technical Climb & Front-Wheel Weighting',
        durationMinutes: 25,
        focus: 'Balance traction between rear wheel grip and keeping the front tire planted on steep grades.',
        coachingCues: [
          'Scoot forward toward the nose of the saddle',
          'Drop chest low and pull elbows down toward the top tube',
          'Pedal smooth circles through loose rocks—avoid mashing',
        ],
      },
      {
        name: 'Standing Power Climbs & Traction Control',
        durationMinutes: 20,
        focus: 'Use short out-of-the-saddle surges over ledges without spinning out the rear tire.',
        coachingCues: [
          'Click one harder gear right before standing',
          'Keep hips hovering over the saddle nose, not far over the bars',
          'Return to seated position smoothly once momentum stabilizes',
        ],
      },
      {
        name: 'Rolling Climb Trail Loop & Recovery Spin',
        durationMinutes: 20,
        focus: 'Chain multiple shifting transitions on undulating singletrack.',
        coachingCues: [
          'Scan ahead for grade changes and pre-select gears early',
          'Communicate gear drops or trail obstacles to riders behind',
          'Hydrate at regroup checkpoints',
        ],
      },
    ],
    safetyNotes:
      'Listen for crunching drivetrains and coach immediate load reduction to prevent snapped chains. Remind riders to step off the trail completely if they dab on a steep pitch.',
    createdBy: 'NICA Starter Library',
    isBuiltIn: true,
    createdAt: BUILT_IN_TIMESTAMP,
    updatedAt: BUILT_IN_TIMESTAMP,
  },
  {
    organizationId: 'NICA_BUILT_IN',
    templateId: 'nica-technical-switchbacks',
    title: 'Technical Trail & Switchbacks',
    category: 'cornering_switchbacks',
    skillLevel: 'intermediate',
    durationMinutes: 90,
    summary:
      'Low-speed balance, ratchet pedaling through rock gardens, and wide-entry climbing/descending switchback progression.',
    equipmentNeeded: [
      '10 flat cones for switchback gates',
      'Portable bike pump & tire plugs',
      'First-aid kit',
    ],
    drills: [
      {
        name: 'Slow-Speed Balance & Trackstand Warmup',
        durationMinutes: 15,
        focus: 'Sharpen micro-balance and steering control at walking speeds.',
        coachingCues: [
          'Turn front wheel slightly into the fall and apply gentle pedal pressure',
          'Keep knees and elbows unlocked to absorb wobble',
          'Eyes up on a fixed spot 10 ft ahead',
        ],
      },
      {
        name: 'Ratchet Pedaling & Rock-Garden Line Choice',
        durationMinutes: 25,
        focus: 'Maintain forward momentum over roots and rocks without striking pedals.',
        coachingCues: [
          'Use quarter-turn forward-and-back pedal strokes to clear obstacles',
          'Pick the straightest smooth exit line before entering the garden',
          'Lighten the front wheel by unweighting hands over square edges',
        ],
      },
      {
        name: 'Climbing & Descending Switchback Progression',
        durationMinutes: 30,
        focus: 'Navigate tight hairpins by entering high/wide and rotating hips and eyes early.',
        coachingCues: [
          'Enter wide on the outside edge—do not cut the inside apex early',
          'Turn head and chin toward the exit trail as soon as the front wheel reaches the turn',
          'Feather brakes lightly before descending switchbacks; stay off front brake mid-turn',
        ],
      },
      {
        name: 'Tech Trail Session & Cool-Down Spin',
        durationMinutes: 20,
        focus: 'Session one designated technical switchback section with coach spotting, then spin out.',
        coachingCues: [
          'Walk and inspect the line before riding it',
          'Celebrate clean attempts and give constructive cue-based feedback',
          'Keep bikes clear of the trail corridor while watching teammates',
        ],
      },
    ],
    safetyNotes:
      'Position a ride leader as spotter on any steep switchback turn. Never pressure riders to ride an obstacle above their comfort level—always provide a clear B-line or walk option.',
    createdBy: 'NICA Starter Library',
    isBuiltIn: true,
    createdAt: BUILT_IN_TIMESTAMP,
    updatedAt: BUILT_IN_TIMESTAMP,
  },
  {
    organizationId: 'NICA_BUILT_IN',
    templateId: 'nica-race-prep-starts',
    title: 'Race-Prep Starts & Passing Drills',
    category: 'race_prep',
    skillLevel: 'advanced',
    durationMinutes: 90,
    summary:
      'High-focus race simulation covering staging call-ups, explosive clip-in starts, courteous singletrack passing, and threshold pacing.',
    equipmentNeeded: [
      'Whistle & stopwatch',
      'Start-chute cones (20+)',
      'Electrolyte hydration reminder check',
      'First-aid kit',
    ],
    drills: [
      {
        name: 'Progressive Race-Pace Warmup & Openers',
        durationMinutes: 20,
        focus: 'Mirror race-morning warmup routine with 10m easy spin plus three 30-second high-cadence openers.',
        coachingCues: [
          'Start easy—save matchbooks for the openers',
          'Spin 95+ RPM during openers with 2 minutes easy recovery between efforts',
          'Take 2–3 sips of water before lining up',
        ],
      },
      {
        name: 'Clip-In Staging & Call-Up Start Sprints',
        durationMinutes: 20,
        focus: 'Practice clean pedal engagement, straight-line acceleration, and calm funneling into singletrack.',
        coachingCues: [
          'Pre-select a medium-hard start gear before the whistle',
          'Position power foot at 2 o’clock and eyes straight down the chute',
          'Hold your line—no sudden swerving in the first 50 meters',
        ],
      },
      {
        name: 'Polite Singletrack Passing ("Rider Back / On Your Left")',
        durationMinutes: 25,
        focus: 'Rehearse NICA-compliant passing etiquette from both the overtaking and yielding rider roles.',
        coachingCues: [
          'Overtaking rider announces clearly: "Rider back! Passing on your left when safe"',
          'Lead rider holds a predictable line and yields at the next safe wide spot',
          'Always say "Thank you!" after completing a pass',
        ],
      },
      {
        name: 'Threshold Lap Simulation & Cooldown',
        durationMinutes: 25,
        focus: 'Execute a 15-minute steady race-pace loop focusing on negative splits and hydration, then 10m easy spin.',
        coachingCues: [
          'Pace the first 3 minutes controlled—avoid blowing up on lap 1',
          'Drink on flat/fire-road sections every 10–15 minutes',
          'Spin easy for 10 full minutes post-effort to clear legs',
        ],
      },
    ],
    safetyNotes:
      'Use a wide dirt road or grass field for start sprints to prevent handlebar tangles. Review NICA sportsmanship and passing rules before running passing drills.',
    createdBy: 'NICA Starter Library',
    isBuiltIn: true,
    createdAt: BUILT_IN_TIMESTAMP,
    updatedAt: BUILT_IN_TIMESTAMP,
  },
  {
    organizationId: 'NICA_BUILT_IN',
    templateId: 'nica-endurance-etiquette',
    title: 'Endurance Group Ride & Trail Etiquette',
    category: 'endurance_trail',
    skillLevel: 'all',
    durationMinutes: 90,
    summary:
      'Aerobic Zone 2 endurance trail ride reinforcing NICA pack spacing, yield triangle courtesy, nutrition habits, and no-drop sweep protocols.',
    equipmentNeeded: [
      'Trail map & regroup checklist',
      'Rider medical cards (cached offline)',
      'First-aid kit, extra water & snacks',
    ],
    drills: [
      {
        name: 'ABCDE Check, Pack Spacing & Yield Triangle Briefing',
        durationMinutes: 15,
        focus: 'Align riders on group roles (Lead, Mid-Pack, Sweep) and multi-use trail etiquette.',
        coachingCues: [
          'Bikes yield to hikers and equestrians; descending riders yield to climbing riders',
          'Call out oncoming trail users early ("Hiker up! 2 more behind me!")',
          'Never pass the lead coach or fall behind the sweep coach',
        ],
      },
      {
        name: 'Zone 2 Conversational Endurance Loop',
        durationMinutes: 50,
        focus: 'Build aerobic base fitness while keeping the squad cohesive and conversational.',
        coachingCues: [
          'Maintain a pace where you can speak in full sentences',
          'Hold 2 bike lengths spacing on climbs and 3–4 bike lengths on descents',
          'Stay on singletrack tread—ride through puddles, never widen the trail',
        ],
      },
      {
        name: 'Sweep Regroup Checkpoints & On-Bike Nutrition',
        durationMinutes: 15,
        focus: 'Practice quick, organized trail-side regroups and fueling every 30 minutes.',
        coachingCues: [
          'Pull completely off the trail single-file at regroup junctions',
          'Eat a small bite and take 4–5 swallows of water at every stop',
          'Sweep confirms headcount before the group rolls again',
        ],
      },
      {
        name: 'Post-Ride Stretch & Trail Stewardship Debrief',
        durationMinutes: 10,
        focus: 'Cool down muscles, inspect bikes for damage, and celebrate trail courtesy moments.',
        coachingCues: [
          'Hold gentle quad, hamstring, and hip-flexor stretches for 20 seconds each',
          'Check riders out in Trailhead attendance before departing',
          'Leave the trailhead cleaner than we found it',
        ],
      },
    ],
    safetyNotes:
      "Confirm TrailSync reservation and verify every squad meets the Two-Adult Rule and the team's configured rider-to-leader ratio before leaving the trailhead. Carry extra water on hot days.",
    createdBy: 'NICA Starter Library',
    isBuiltIn: true,
    createdAt: BUILT_IN_TIMESTAMP,
    updatedAt: BUILT_IN_TIMESTAMP,
  },
];

const BUILT_IN_MAP = new Map<string, PracticeTemplate>(
  BUILT_IN_NICA_TEMPLATES.map((t) => [t.templateId, t]),
);

export function isBuiltInTemplateId(templateId: string): boolean {
  return BUILT_IN_MAP.has(templateId);
}

export function getBuiltInTemplateById(templateId: string): PracticeTemplate | null {
  return BUILT_IN_MAP.get(templateId) ?? null;
}

export function buildSessionPlanFromTemplate(template: PracticeTemplate): SessionPlan {
  const [firstDrill, ...restDrills] = template.drills;
  const warmup = firstDrill
    ? `${firstDrill.name} (${firstDrill.durationMinutes}m): ${firstDrill.focus}`.slice(0, 1000)
    : template.summary.slice(0, 1000);

  const skillFocus = `${template.title} — ${template.summary}`.slice(0, 1000);

  const mainDrills = restDrills.length > 0 ? restDrills : template.drills;
  const mainSet = mainDrills
    .map(
      (drill) =>
        `• ${drill.name} (${drill.durationMinutes}m): ${drill.focus} [Cues: ${drill.coachingCues.join('; ')}]`,
    )
    .join('\n')
    .slice(0, 2000);

  const noteParts: string[] = [];
  if (template.equipmentNeeded.length > 0) {
    noteParts.push(`Equipment: ${template.equipmentNeeded.join(', ')}`);
  }
  if (template.safetyNotes) {
    noteParts.push(`Safety: ${template.safetyNotes}`);
  }
  const coachNotes = noteParts.join('\n').slice(0, 2000);

  return {
    warmup,
    skillFocus,
    mainSet,
    coachNotes,
    templateId: template.templateId,
    templateTitle: template.title,
  };
}
