const mongoose = require('mongoose');

const maintenanceSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    asset: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Asset',
      required: true,
      index: true,
    },
    reportedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    issueTitle: {
      type: String,
      required: [true, 'Issue title is required'],
      trim: true,
      maxlength: 150,
    },
    issueDescription: {
      type: String,
      required: [true, 'Issue description is required'],
      trim: true,
      maxlength: 1000,
    },
    priority: {
      type: String,
      enum: ['Low', 'Medium', 'High', 'Critical'],
      default: 'Medium',
    },
    quantity: {
      type: Number,
      min: 1,
      default: 1,
    },
    evidenceImage: {
      type: String,
      default: '',
    },
    reportedDate: {
      type: Date,
      default: Date.now,
    },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected', 'Technician Assigned', 'In Progress', 'Resolved'],
      default: 'Pending',
      index: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: '',
    },
    technicianName: {
      type: String,
      trim: true,
      default: '',
    },
    technicianContact: {
      type: String,
      trim: true,
      default: '',
    },
    repairDetails: {
      type: String,
      trim: true,
      default: '',
    },
    cost: {
      type: Number,
      min: 0,
      default: 0,
    },
    fitForUse: {
      type: Boolean,
      default: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Maintenance', maintenanceSchema);
