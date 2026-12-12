const { z } = require('zod');

const createAllocationSchema = z
  .object({
    assetId: z.string().min(1, 'Asset is required'),
    allocatedToUserId: z.string().optional().nullable(),
    allocatedToDepartmentId: z.string().optional().nullable(),
    quantity: z.coerce.number().int().min(1).optional().default(1),
    allocationDate: z.string().optional(),
    expectedReturnDate: z.string().optional().nullable(),
    notes: z.string().trim().max(500).optional().default(''),
  })
  .refine((d) => d.allocatedToUserId || d.allocatedToDepartmentId, {
    message: 'Select an employee or department to allocate to',
    path: ['allocatedToUserId'],
  });

const returnAllocationSchema = z.object({
  returnCondition: z.enum(['New', 'Good', 'Fair', 'Poor', 'Damaged']).optional(),
  notes: z.string().trim().max(500).optional().default(''),
});

const createTransferSchema = z
  .object({
    assetId: z.string().min(1, 'Asset is required'),
    toUserId: z.string().optional().nullable(),
    toDepartmentId: z.string().optional().nullable(),
    quantity: z.coerce.number().int().min(1).optional().default(1),
    reason: z.string().trim().min(3, 'Transfer reason is required').max(300),
    notes: z.string().trim().max(500).optional().default(''),
  })
  .refine((d) => d.toUserId || d.toDepartmentId, {
    message: 'Destination employee or department is required',
    path: ['toUserId'],
  });

const reviewTransferSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  rejectionReason: z.string().trim().max(300).optional().default(''),
  newLocation: z.string().trim().max(150).optional().default(''),
});

const createBookingSchema = z.object({
  assetId: z.string().min(1, 'Resource is required'),
  startTime: z.string().min(1, 'Start time is required'),
  endTime: z.string().min(1, 'End time is required'),
  purpose: z.string().trim().min(3, 'Booking purpose is required').max(300),
  notes: z.string().trim().max(500).optional().default(''),
});

const rescheduleBookingSchema = z.object({
  startTime: z.string().min(1, 'Start time is required'),
  endTime: z.string().min(1, 'End time is required'),
});

module.exports = {
  createAllocationSchema,
  returnAllocationSchema,
  createTransferSchema,
  reviewTransferSchema,
  createBookingSchema,
  rescheduleBookingSchema,
};
