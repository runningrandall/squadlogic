import {
  BUILT_IN_NICA_TEMPLATES,
  CreatePracticeTemplateSchema,
  TurnoutForecastQuerySchema,
  buildSessionPlanFromTemplate,
  getBuiltInTemplateById,
  isBuiltInTemplateId,
  type PracticeTemplate,
} from '../practice-template.js';
import { trace } from '../../test-utils/trace.js';

describe('practice-template domain', () => {
  it('ships 6 curated NICA built-in starter templates with real drills and cues', () => {
    expect(BUILT_IN_NICA_TEMPLATES).toHaveLength(6);
    for (const tpl of BUILT_IN_NICA_TEMPLATES) {
      expect(tpl.isBuiltIn).toBe(true);
      expect(tpl.drills.length).toBeGreaterThanOrEqual(3);
      expect(tpl.equipmentNeeded.length).toBeGreaterThan(0);
      expect(isBuiltInTemplateId(tpl.templateId)).toBe(true);
      expect(getBuiltInTemplateById(tpl.templateId)?.title).toBe(tpl.title);
    }
    expect(isBuiltInTemplateId('custom-id')).toBe(false);
    expect(getBuiltInTemplateById('custom-id')).toBeNull();
  });

  it('contains zero hardcoded 6:1 ratio literals in built-in starter templates', () => {
    trace("FR-022-AC-2");
    for (const tpl of BUILT_IN_NICA_TEMPLATES) {
      expect(JSON.stringify(tpl)).not.toContain('6:1');
      const plan = buildSessionPlanFromTemplate(tpl);
      expect(plan.coachNotes).not.toContain('6:1');
    }
    const neutral = getBuiltInTemplateById('nica-neutral-ready')!;
    const endurance = getBuiltInTemplateById('nica-endurance-etiquette')!;
    expect(neutral.safetyNotes).toContain("configured rider-to-leader ratio");
    expect(endurance.safetyNotes).toContain("configured rider-to-leader ratio");
  });

  it('builds structured SessionPlan from a multi-drill template and single-drill/empty-drill templates', () => {
    const builtIn = BUILT_IN_NICA_TEMPLATES[0];
    const plan = buildSessionPlanFromTemplate(builtIn);
    expect(plan.templateId).toBe(builtIn.templateId);
    expect(plan.templateTitle).toBe(builtIn.title);
    expect(plan.warmup).toContain(builtIn.drills[0].name);
    expect(plan.skillFocus).toContain(builtIn.title);
    expect(plan.mainSet).toContain(builtIn.drills[1].name);
    expect(plan.coachNotes).toContain('Equipment:');
    expect(plan.coachNotes).toContain('Safety:');

    const singleDrillTemplate: PracticeTemplate = {
      organizationId: 'org-1',
      templateId: 'tpl-1',
      title: 'Quick Trail Work',
      category: 'trail_work',
      skillLevel: 'all',
      durationMinutes: 60,
      summary: 'Corridor brushing and drainage clearing.',
      equipmentNeeded: [],
      drills: [
        {
          name: 'Drainage Nick Clearing',
          durationMinutes: 60,
          focus: 'Clear water bars along switchbacks',
          coachingCues: ['Gloves and eye protection on'],
        },
      ],
      safetyNotes: null,
      createdBy: 'coach-1',
      isBuiltIn: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const singlePlan = buildSessionPlanFromTemplate(singleDrillTemplate);
    expect(singlePlan.mainSet).toContain('Drainage Nick Clearing');
    expect(singlePlan.coachNotes).toBe('');

    const emptyDrillsPlan = buildSessionPlanFromTemplate({
      ...singleDrillTemplate,
      drills: [],
    });
    expect(emptyDrillsPlan.warmup).toBe('Corridor brushing and drainage clearing.');
  });

  it('validates CreatePracticeTemplateSchema and TurnoutForecastQuerySchema defaults', () => {
    const parsed = CreatePracticeTemplateSchema.parse({
      title: 'Cornering Lab',
      category: 'cornering_switchbacks',
      durationMinutes: 75,
      summary: 'Flat cornering reps',
      drills: [
        {
          name: 'Cone Arcs',
          durationMinutes: 30,
          focus: 'Weight outside pedal',
          coachingCues: ['Drop outside foot'],
        },
      ],
    });
    expect(parsed.skillLevel).toBe('all');
    expect(parsed.equipmentNeeded).toEqual([]);

    expect(TurnoutForecastQuerySchema.parse({}).days).toBe(21);
    expect(TurnoutForecastQuerySchema.parse({ days: '14' }).days).toBe(14);
  });
});
