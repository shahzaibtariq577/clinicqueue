import { z } from 'zod';

const shortText = (label: string, max: number) => z.string().trim().max(max, `${label} is too long`).default('');
const textList = (_label: string, maxItems = 30) => z.array(z.string().trim().min(1).max(160)).max(maxItems).default([]);

export const saveConsultationSchema = z.object({
  symptoms: textList('Symptoms'),
  clinicalHistory: shortText('Clinical history', 3000),
  diagnosis: textList('Diagnosis'),
  examinationNotes: shortText('Examination notes', 3000),
  treatmentPlan: shortText('Treatment plan', 3000),
  followUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  followUpInstructions: shortText('Follow-up instructions', 1000),
  vitals: z.object({
    bloodPressure: shortText('Blood pressure', 30),
    temperature: shortText('Temperature', 20),
    pulse: shortText('Pulse', 20),
    oxygenSaturation: shortText('Oxygen saturation', 20),
    height: shortText('Height', 20),
    weight: shortText('Weight', 20),
  }).default({ bloodPressure: '', temperature: '', pulse: '', oxygenSaturation: '', height: '', weight: '' }),
});
export type SaveConsultationInput = z.infer<typeof saveConsultationSchema>;
