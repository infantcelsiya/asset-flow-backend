const { z } = require('zod');

const updateOrgSettingsSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  requireEmployeeApproval: z.boolean().optional(),
  requireDepartmentHeadApprovalForTransfers: z.boolean().optional(),
  lowStockThreshold: z.number().int().min(1).max(1000).optional(),
});

const departmentSchema = z.object({
  name: z.string().trim().min(2, 'Department name is required').max(100),
  code: z.string().trim().max(20).optional().default(''),
  description: z.string().trim().max(500).optional().default(''),
  headId: z.string().optional().nullable(),
});

const createEmployeeSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  phone: z.string().trim().min(7, 'Phone is required').max(25),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  role: z.enum(['Admin', 'Asset Manager', 'Department Head', 'Employee']),
  departmentId: z.string().optional().nullable(),
  employeeId: z.string().trim().max(50).optional().default(''),
  status: z.enum(['Active', 'Pending', 'Inactive']).optional().default('Active'),
});

const updateEmployeeSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(7).max(25).optional(),
  role: z.enum(['Admin', 'Asset Manager', 'Department Head', 'Employee']).optional(),
  departmentId: z.string().optional().nullable(),
  employeeId: z.string().trim().max(50).optional(),
  status: z.enum(['Active', 'Pending', 'Inactive']).optional(),
});

module.exports = {
  updateOrgSettingsSchema,
  departmentSchema,
  createEmployeeSchema,
  updateEmployeeSchema,
};
