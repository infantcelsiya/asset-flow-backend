const mongoose = require('mongoose');

const TRACKING_TYPES = ['Individual', 'Bulk'];
const ASSET_STATUSES = [
  'Available',
  'Allocated',
  'Reserved',
  'Under Maintenance',
  'Lost',
  'Retired',
  'Disposed',
];
const ASSET_CONDITIONS = ['New', 'Good', 'Fair', 'Poor', 'Damaged'];

const assetSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
      index: true,
    },
    assetTag: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    name: {
      type: String,
      required: [true, 'Asset name is required'],
      trim: true,
      maxlength: 150,
    },
    category: {
      type: String,
      required: [true, 'Asset category is required'],
      trim: true,
      maxlength: 80,
      index: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    trackingType: {
      type: String,
      enum: TRACKING_TYPES,
      required: true,
    },
    totalQuantity: {
      type: Number,
      required: true,
      min: 0,
      default: 1,
    },
    availableQuantity: {
      type: Number,
      required: true,
      min: 0,
      default: 1,
    },
    allocatedQuantity: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    maintenanceQuantity: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    unitPrice: {
      type: Number,
      min: 0,
      default: 0,
    },
    location: {
      type: String,
      required: [true, 'Location is required'],
      trim: true,
      maxlength: 150,
    },
    condition: {
      type: String,
      enum: ASSET_CONDITIONS,
      default: 'Good',
    },
    purchaseDate: {
      type: Date,
      default: null,
    },
    serialNumber: {
      type: String,
      trim: true,
      default: '',
    },
    image: {
      type: String,
      default: '',
    },
    documents: [
      {
        name: String,
        url: String,
        uploadedAt: { type: Date, default: Date.now },
      },
    ],
    isBookable: {
      type: Boolean,
      default: false,
      index: true,
    },
    status: {
      type: String,
      enum: ASSET_STATUSES,
      default: 'Available',
      index: true,
    },
    currentAssignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  { timestamps: true }
);

assetSchema.index({ organization: 1, assetTag: 1 }, { unique: true });

assetSchema.statics.TRACKING_TYPES = TRACKING_TYPES;
assetSchema.statics.ASSET_STATUSES = ASSET_STATUSES;
assetSchema.statics.ASSET_CONDITIONS = ASSET_CONDITIONS;

module.exports = mongoose.model('Asset', assetSchema);
