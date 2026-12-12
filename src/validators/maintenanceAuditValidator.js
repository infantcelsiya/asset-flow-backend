const { z } = require('zod');

const createMaintenanceSchema = z.object({
  assetId: z.string().min(1, 'Asset is required'),
  issueTitle: z.string().trim().min(3, 'Issue title is required').max(150),
  issueDescription: z.string().trim().min(5, 'Issue description is required').max(1000),
  priority: z.enum(['Low', 'Medium', 'High', 'Critical']).optional().default('Medium'),
  quantity: z.coerce.number().int().min(1).optional().default(1),
});

const reviewMaintenanceSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  rejectionReason: z.string().trim().max(300).optional().default(''),
});

const assignTechnicianSchema = z.object({
  technicianName: z.string().trim().min(2, 'Technician name is required').max(120),
  technicianContact: z.string().trim().max(100).optional().default(''),
});

const updateMaintenanceProgressSchema = z.object({
  status: z.enum(['In Progress', 'Resolved']),
  repairDetails: z.string().trim().max(1000).optional().default(''),
  cost: z.coerce.number().min(0).optional().default(0),
  fitForUse: z.preprocess((v) => v !== false && v !== 'false', z.boolean().optional().default(true)),
});

const createAuditSchema = z.object({
  title: z.string().trim().min(3, 'Audit title is required').max(150),
  departmentIds: z.array(z.string()).optional().default([]),
  location: z.string().trim().max(150).optional().default(''),
  auditorIds: z.array(z.string()).min(1, 'Select at least one auditor'),
});

const verifyAuditItemSchema = z.object({
  status: z.enum(['Verified', 'Missing', 'Damaged', 'Not Found']),
  verifiedQuantity: z.coerce.number().int().min(0).optional(),
  remarks: z.string().trim().max(500).optional().default(''),
});

module.exports = {
  createMaintenanceSchema,
  reviewMaintenanceSchema,
  assignTechnicianSchema,
  updateMaintenanceProgressSchema,
  createAuditSchema,
  verifyAuditItemSchema,
};
