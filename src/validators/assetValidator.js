const { z } = require('zod');

const createAssetSchema = z.object({
  name: z.string().trim().min(2, 'Asset name is required').max(150),
  category: z.string().trim().min(2, 'Category is required').max(80),
  description: z.string().trim().max(1000).optional().default(''),
  trackingType: z.enum(['Individual', 'Bulk']),
  totalQuantity: z.coerce.number().int().min(1).optional().default(1),
  availableQuantity: z.coerce.number().int().min(0).optional(),
  unitPrice: z.coerce.number().min(0).optional().default(0),
  location: z.string().trim().min(2, 'Location is required').max(150),
  condition: z.enum(['New', 'Good', 'Fair', 'Poor', 'Damaged']).optional().default('Good'),
  purchaseDate: z.string().optional().nullable(),
  serialNumber: z.string().trim().max(100).optional().default(''),
  departmentId: z.string().optional().nullable(),
  isBookable: z.preprocess(
    (v) => v === true || v === 'true',
    z.boolean().optional().default(false)
  ),
});

const updateAssetSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  category: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(1000).optional(),
  unitPrice: z.coerce.number().min(0).optional(),
  location: z.string().trim().min(2).max(150).optional(),
  condition: z.enum(['New', 'Good', 'Fair', 'Poor', 'Damaged']).optional(),
  purchaseDate: z.string().optional().nullable(),
  serialNumber: z.string().trim().max(100).optional(),
  departmentId: z.string().optional().nullable(),
  isBookable: z.preprocess((v) => v === true || v === 'true', z.boolean().optional()),
  status: z
    .enum(['Available', 'Allocated', 'Reserved', 'Under Maintenance', 'Lost', 'Retired', 'Disposed'])
    .optional(),
});

const addStockSchema = z.object({
  quantity: z.coerce.number().int().min(1, 'Quantity to add must be at least 1'),
});

module.exports = {
  createAssetSchema,
  updateAssetSchema,
  addStockSchema,
};
