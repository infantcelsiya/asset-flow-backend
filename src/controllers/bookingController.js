const Asset = require('../models/Asset');
const Booking = require('../models/Booking');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, AppError } = require('../utils/apiResponse');
const { createNotification } = require('../services/notificationService');
const { logActivity } = require('../services/activityLogService');

// In-process per-resource mutex to serialize concurrent booking checks
const resourceLocks = new Map();
const withResourceLock = async (resourceId, fn) => {
  const key = resourceId.toString();
  const prev = resourceLocks.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  resourceLocks.set(key, prev.then(() => current));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (resourceLocks.get(key) === current) {
      resourceLocks.delete(key);
    }
  }
};

const syncBookingStatuses = async (organizationId) => {
  const now = new Date();
  await Promise.all([
    Booking.updateMany(
      {
        organization: organizationId,
        status: 'Upcoming',
        startTime: { $lte: now },
        endTime: { $gt: now },
      },
      { $set: { status: 'Ongoing' } }
    ),
    Booking.updateMany(
      {
        organization: organizationId,
        status: { $in: ['Upcoming', 'Ongoing'] },
        endTime: { $lte: now },
      },
      { $set: { status: 'Completed' } }
    ),
  ]);
};

const createBooking = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const { assetId, startTime, endTime, purpose, notes } = req.body;

  const start = new Date(startTime);
  const end = new Date(endTime);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new AppError('Invalid booking start or end time', 400);
  }
  if (end <= start) {
    throw new AppError('End time must be after start time', 400);
  }

  const asset = await Asset.findOne({ _id: assetId, organization: orgId });
  if (!asset) throw new AppError('Shared resource not found', 404);

  if (!asset.isBookable) {
    throw new AppError('This asset is not marked as a bookable shared resource', 400);
  }
  if (['Under Maintenance', 'Retired', 'Disposed', 'Lost'].includes(asset.status)) {
    throw new AppError(`Resource is currently ${asset.status} and cannot be booked`, 400);
  }

  const booking = await withResourceLock(assetId, async () => {
    // Critical overlap condition: existing.startTime < requested.endTime && existing.endTime > requested.startTime
    const overlapping = await Booking.findOne({
      organization: orgId,
      asset: assetId,
      status: { $in: ['Upcoming', 'Ongoing'] },
      startTime: { $lt: end },
      endTime: { $gt: start },
    });

    if (overlapping) {
      throw new AppError(
        'This resource is already booked during the requested time slot',
        409
      );
    }

    return Booking.create({
      organization: orgId,
      asset: asset._id,
      bookedBy: req.user._id,
      department: req.user.department?._id || null,
      startTime: start,
      endTime: end,
      purpose,
      notes,
      status: start <= new Date() ? 'Ongoing' : 'Upcoming',
    });
  });

  await createNotification({
    organization: orgId,
    recipient: req.user._id,
    title: 'Resource Booking Confirmed',
    message: `Booked ${asset.name} (${asset.assetTag}) from ${start.toLocaleString()} to ${end.toLocaleString()}.`,
    type: 'success',
    module: 'booking',
    recordId: booking._id,
  });

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Booked ${asset.name} (${asset.assetTag})`,
    module: 'booking',
    recordId: booking._id,
  });

  const populated = await Booking.findById(booking._id)
    .populate('asset', 'assetTag name category location')
    .populate('bookedBy', 'fullName email')
    .populate('department', 'name');

  return sendSuccess(res, 201, 'Resource booked successfully', { booking: populated });
});

const listBookings = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  await syncBookingStatuses(orgId);

  const { assetId = '', status = '', mine = '', page = 1, limit = 50 } = req.query;
  const query = { organization: orgId };

  if (mine === 'true' || (req.user.role === 'Employee' && !assetId)) {
    query.bookedBy = req.user._id;
  } else if (req.user.role === 'Department Head' && !assetId) {
    query.$or = [{ department: req.user.department?._id }, { bookedBy: req.user._id }];
  }

  if (assetId) query.asset = assetId;
  if (status) query.status = status;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));

  const [bookings, total] = await Promise.all([
    Booking.find(query)
      .populate('asset', 'assetTag name category location')
      .populate('bookedBy', 'fullName email')
      .populate('department', 'name')
      .sort({ startTime: 1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    Booking.countDocuments(query),
  ]);

  return sendSuccess(
    res,
    200,
    'Bookings retrieved',
    { bookings },
    { total, page: pageNum, totalPages: Math.ceil(total / limitNum) || 1 }
  );
});

const rescheduleBooking = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { startTime, endTime } = req.body;
  const orgId = req.user.organization._id;

  const start = new Date(startTime);
  const end = new Date(endTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw new AppError('Invalid start or end time', 400);
  }

  const booking = await Booking.findOne({ _id: id, organization: orgId });
  if (!booking) throw new AppError('Booking not found', 404);

  const isOwner = booking.bookedBy.toString() === req.user._id.toString();
  if (!isOwner && !['Admin', 'Asset Manager'].includes(req.user.role)) {
    throw new AppError('You do not have permission to reschedule this booking', 403);
  }

  if (['Cancelled', 'Completed'].includes(booking.status)) {
    throw new AppError(`Cannot reschedule a ${booking.status} booking`, 400);
  }

  const updated = await withResourceLock(booking.asset, async () => {
    const overlapping = await Booking.findOne({
      _id: { $ne: booking._id },
      organization: orgId,
      asset: booking.asset,
      status: { $in: ['Upcoming', 'Ongoing'] },
      startTime: { $lt: end },
      endTime: { $gt: start },
    });

    if (overlapping) {
      throw new AppError('Requested reschedule slot overlaps with an existing booking', 409);
    }

    booking.startTime = start;
    booking.endTime = end;
    await booking.save();
    return booking;
  });

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: 'Rescheduled booking',
    module: 'booking',
    recordId: updated._id,
  });

  const populated = await Booking.findById(updated._id)
    .populate('asset', 'assetTag name category location')
    .populate('bookedBy', 'fullName email');

  return sendSuccess(res, 200, 'Booking rescheduled', { booking: populated });
});

const cancelBooking = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const orgId = req.user.organization._id;

  const booking = await Booking.findOne({ _id: id, organization: orgId }).populate('asset', 'name assetTag');
  if (!booking) throw new AppError('Booking not found', 404);

  const isOwner = booking.bookedBy.toString() === req.user._id.toString();
  if (!isOwner && !['Admin', 'Asset Manager'].includes(req.user.role)) {
    throw new AppError('You do not have permission to cancel this booking', 403);
  }

  if (booking.status === 'Cancelled') {
    throw new AppError('Booking is already cancelled', 400);
  }

  booking.status = 'Cancelled';
  booking.cancelledBy = req.user._id;
  booking.cancelReason = req.body?.reason || '';
  await booking.save();

  await createNotification({
    organization: orgId,
    recipient: booking.bookedBy,
    title: 'Booking Cancelled',
    message: `Booking for ${booking.asset?.name || 'resource'} has been cancelled.`,
    type: 'warning',
    module: 'booking',
    recordId: booking._id,
  });

  await logActivity({
    organization: orgId,
    user: req.user._id,
    action: `Cancelled booking for ${booking.asset?.name || 'resource'}`,
    module: 'booking',
    recordId: booking._id,
  });

  return sendSuccess(res, 200, 'Booking cancelled', { booking });
});

module.exports = {
  createBooking,
  listBookings,
  rescheduleBooking,
  cancelBooking,
};
