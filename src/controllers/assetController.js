const Asset = require('../models/Asset');
const Allocation = require('../models/Allocation');
const Maintenance = require('../models/Maintenance');
const Transfer = require('../models/Transfer');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, AppError } = require('../utils/apiResponse');
const { logActivity } = require('../services/activityLogService');

const generateNextAssetTag = async (organizationId) => {
  const count = await Asset.countDocuments({ organization: organizationId });
  let seq = count + 1;
  // Ensure uniqueness even if records were deleted
  while (true) {
    const tag = `AF-${String(seq).padStart(4, '0')}`;
    const exists = await Asset.exists({ organization: organizationId, assetTag: tag });
    if (!exists) return tag;
    seq += 1;
  }
};

const createAsset = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const {
    name,
    category,
    description,
    trackingType,
    totalQuantity,
    availableQuantity,
    unitPrice,
    location,
    condition,
    purchaseDate,
    serialNumber,
    departmentId,
    isBookable,
  } = req.body;

  let finalTotal = 1;
  let finalAvailable = 1;

  if (trackingType === 'Individual') {
    finalTotal = 1;
    finalAvailable = 1;
  } else {
    finalTotal = Math.max(1, Number(totalQuantity) || 1);
    finalAvailable =
      availableQuantity !== undefined ? Number(availableQuantity) : finalTotal;
    if (finalAvailable < 0 || finalAvailable > finalTotal) {
      throw new AppError('Available quantity must be between 0 and total quantity', 400);
    }
  }

  const assetTag = await generateNextAssetTag(orgId);

  let imagePath = '';
  const documents = [];
  if (req.files) {
    if (req.files.image?.[0]) {
      imagePath = `/uploads/assets/${req.files.image[0].filename}`;
    }
    if (req.files.documents?.length) {
      req.files.documents.forEach((f) => {
        documents.push({
          name: f.originalname,
          url: `/uploads/assets/${f.filename}`,
        });
      });
    }
  }

  const asset = await Asset.create({
    organization: orgId,
    department: departmentId || null,
    assetTag,
    name,
    category,
    description,
    trackingType,
    totalQuantity: finalTotal,
    availableQuantity: finalAvailable,
    allocatedQuantity: finalTotal - finalAvailable,
    maintenanceQuantity: 0,
    unitPrice,
    location,
    condition,
    purchaseDate: purchaseDate ? new Date(purchaseDate) : null,
    serialNumber: trackingType === 'Individual' ? serialNumber : '',
    image: imagePath,
    documents,
    isBookable: Boolean(isBookable),
    status: finalAvailable > 0 ? 'Available' : 'Allocated',
    createdBy: req.user._id,
  });

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Registered ${trackingType} asset ${asset.name} (${asset.assetTag})`,
    module: 'asset',
    recordId: asset._id,
  });

  const populated = await Asset.findById(asset._id).populate('department', 'name code');
  return sendSuccess(res, 201, 'Asset registered successfully', { asset: populated });
});

const listAssets = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const {
    search = '',
    category = '',
    location = '',
    condition = '',
    status = '',
    trackingType = '',
    isBookable = '',
    departmentId = '',
    page = 1,
    limit = 20,
  } = req.query;

  const query = { organization: orgId };

  if (req.user.role === 'Department Head' && isBookable !== 'true') {
    query.department = req.user.department?._id || null;
  } else if (departmentId) {
    query.department = departmentId;
  }

  if (category) query.category = new RegExp(`^${category}$`, 'i');
  if (location) query.location = new RegExp(location.trim(), 'i');
  if (condition) query.condition = condition;
  if (status) query.status = status;
  if (trackingType) query.trackingType = trackingType;
  if (isBookable === 'true') query.isBookable = true;

  if (search) {
    const regex = new RegExp(search.trim(), 'i');
    query.$or = [{ name: regex }, { assetTag: regex }, { serialNumber: regex }, { category: regex }];
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));

  const [assets, total] = await Promise.all([
    Asset.find(query)
      .populate('department', 'name code')
      .populate('currentAssignedTo', 'fullName email')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    Asset.countDocuments(query),
  ]);

  return sendSuccess(
    res,
    200,
    'Assets retrieved',
    { assets },
    { total, page: pageNum, totalPages: Math.ceil(total / limitNum) || 1 }
  );
});

const getInventorySummary = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const threshold = req.user.organization?.settings?.lowStockThreshold || 5;

  const [totals, categoryBreakdown, lowStockItems] = await Promise.all([
    Asset.aggregate([
      { $match: { organization: orgId } },
      {
        $group: {
          _id: null,
          totalAssets: { $sum: 1 },
          totalQuantity: { $sum: '$totalQuantity' },
          availableQuantity: { $sum: '$availableQuantity' },
          allocatedQuantity: { $sum: '$allocatedQuantity' },
          maintenanceQuantity: { $sum: '$maintenanceQuantity' },
        },
      },
    ]),
    Asset.aggregate([
      { $match: { organization: orgId } },
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 },
          totalQuantity: { $sum: '$totalQuantity' },
          availableQuantity: { $sum: '$availableQuantity' },
        },
      },
      { $sort: { count: -1 } },
    ]),
    Asset.find({
      organization: orgId,
      trackingType: 'Bulk',
      availableQuantity: { $lte: threshold },
    })
      .select('assetTag name category availableQuantity totalQuantity location')
      .lean(),
  ]);

  const summary = totals[0] || {
    totalAssets: 0,
    totalQuantity: 0,
    availableQuantity: 0,
    allocatedQuantity: 0,
    maintenanceQuantity: 0,
  };

  return sendSuccess(res, 200, 'Inventory summary retrieved', {
    summary,
    lowStockThreshold: threshold,
    lowStockItems,
    categoryBreakdown,
  });
});

const getAssetDetails = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const orgId = req.user.organization._id;

  const asset = await Asset.findOne({ _id: id, organization: orgId })
    .populate('department', 'name code')
    .populate('currentAssignedTo', 'fullName email role')
    .lean();

  if (!asset) throw new AppError('Asset not found', 404);

  const [allocations, maintenanceHistory, transferHistory] = await Promise.all([
    Allocation.find({ asset: id, organization: orgId })
      .populate('allocatedToUser', 'fullName email')
      .populate('allocatedToDepartment', 'name')
      .populate('allocatedBy', 'fullName')
      .sort({ createdAt: -1 })
      .lean(),
    Maintenance.find({ asset: id, organization: orgId })
      .populate('reportedBy', 'fullName email')
      .sort({ createdAt: -1 })
      .lean(),
    Transfer.find({ asset: id, organization: orgId })
      .populate('fromUser', 'fullName')
      .populate('toUser', 'fullName')
      .populate('fromDepartment', 'name')
      .populate('toDepartment', 'name')
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  return sendSuccess(res, 200, 'Asset details retrieved', {
    asset,
    allocations,
    maintenanceHistory,
    transferHistory,
  });
});

const updateAsset = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const orgId = req.user.organization._id;
  const asset = await Asset.findOne({ _id: id, organization: orgId });
  if (!asset) throw new AppError('Asset not found', 404);

  const updatable = [
    'name',
    'category',
    'description',
    'unitPrice',
    'location',
    'condition',
    'serialNumber',
    'isBookable',
    'status',
  ];

  updatable.forEach((field) => {
    if (req.body[field] !== undefined) {
      asset[field] = req.body[field];
    }
  });

  if (req.body.departmentId !== undefined) {
    asset.department = req.body.departmentId || null;
  }
  if (req.body.purchaseDate !== undefined) {
    asset.purchaseDate = req.body.purchaseDate ? new Date(req.body.purchaseDate) : null;
  }

  if (req.files?.image?.[0]) {
    asset.image = `/uploads/assets/${req.files.image[0].filename}`;
  }
  if (req.files?.documents?.length) {
    req.files.documents.forEach((f) => {
      asset.documents.push({
        name: f.originalname,
        url: `/uploads/assets/${f.filename}`,
      });
    });
  }

  await asset.save();

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Updated asset ${asset.name} (${asset.assetTag})`,
    module: 'asset',
    recordId: asset._id,
  });

  const populated = await Asset.findById(asset._id).populate('department', 'name code');
  return sendSuccess(res, 200, 'Asset updated successfully', { asset: populated });
});

const addStock = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { quantity } = req.body;
  const orgId = req.user.organization._id;

  const asset = await Asset.findOne({ _id: id, organization: orgId });
  if (!asset) throw new AppError('Asset not found', 404);

  if (asset.trackingType !== 'Bulk') {
    throw new AppError('Stock can only be added to Bulk Inventory items', 400);
  }

  const updated = await Asset.findOneAndUpdate(
    { _id: id, organization: orgId, trackingType: 'Bulk' },
    {
      $inc: { totalQuantity: quantity, availableQuantity: quantity },
      $set: { status: 'Available' },
    },
    { new: true }
  ).populate('department', 'name code');

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Added ${quantity} stock to ${updated.name} (${updated.assetTag})`,
    module: 'asset',
    recordId: updated._id,
  });

  return sendSuccess(res, 200, 'Stock added successfully', { asset: updated });
});

module.exports = {
  createAsset,
  listAssets,
  getInventorySummary,
  getAssetDetails,
  updateAsset,
  addStock,
};
