const mongoose = require('mongoose');

const auditItemSchema = new mongoose.Schema({
  asset: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Asset',
    required: true,
  },
  expectedQuantity: {
    type: Number,
    default: 1,
  },
  verifiedQuantity: {
    type: Number,
    default: 0,
  },
  status: {
    type: String,
    enum: ['Pending', 'Verified', 'Missing', 'Damaged', 'Not Found'],
    default: 'Pending',
  },
  remarks: {
    type: String,
    trim: true,
    default: '',
  },
  evidenceUrl: {
    type: String,
    default: '',
  },
  checkedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  checkedAt: {
    type: Date,
    default: null,
  },
});

const auditSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Audit title is required'],
      trim: true,
      maxlength: 150,
    },
    departments: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Department',
      },
    ],
    location: {
      type: String,
      trim: true,
      default: '',
    },
    auditors: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    status: {
      type: String,
      enum: ['In Progress', 'Completed', 'Locked'],
      default: 'In Progress',
      index: true,
    },
    items: [auditItemSchema],
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    closedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    closedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Audit', auditSchema);
