const Asset = require('../models/Asset');
const Allocation = require('../models/Allocation');
const Transfer = require('../models/Transfer');
const Booking = require('../models/Booking');
const Maintenance = require('../models/Maintenance');
const Audit = require('../models/Audit');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, AppError } = require('../utils/apiResponse');

const getReport = asyncHandler(async (req, res) => {
  const { type } = req.params;
  const orgId = req.user.organization._id;
  const { startDate, endDate, departmentId, category, search } = req.query;

  const effectiveDeptId =
    req.user.role === 'Department Head' ? req.user.department?._id : departmentId;

  const dateFilter = {};
  if (startDate) dateFilter.$gte = new Date(startDate);
  if (endDate) {
    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);
    dateFilter.$lte = end;
  }

  let rows = [];

  switch (type) {
    case 'inventory':
    case 'availability': {
      const q = { organization: orgId };
      if (effectiveDeptId) q.department = effectiveDeptId;
      if (category) q.category = new RegExp(`^${category}$`, 'i');
      if (search) q.$or = [{ name: new RegExp(search, 'i') }, { assetTag: new RegExp(search, 'i') }];
      if (type === 'availability') q.status = { $in: ['Available', 'Allocated'] };

      const assets = await Asset.find(q).populate('department', 'name').sort({ assetTag: 1 }).lean();
      rows = assets.map((a) => ({
        assetTag: a.assetTag,
        name: a.name,
        category: a.category,
        trackingType: a.trackingType,
        department: a.department?.name || 'Unassigned',
        location: a.location,
        status: a.status,
        totalQuantity: a.totalQuantity,
        availableQuantity: a.availableQuantity,
        allocatedQuantity: a.allocatedQuantity,
        unitPrice: a.unitPrice,
      }));
      break;
    }

    case 'department-allocation': {
      const q = { organization: orgId, status: { $in: ['Active', 'Overdue'] } };
      if (effectiveDeptId) q.allocatedToDepartment = effectiveDeptId;
      const allocations = await Allocation.find(q)
        .populate('asset', 'assetTag name category')
        .populate('allocatedToDepartment', 'name')
        .populate('allocatedToUser', 'fullName')
        .lean();
      rows = allocations.map((al) => ({
        assetTag: al.asset?.assetTag || '-',
        assetName: al.asset?.name || '-',
        category: al.asset?.category || '-',
        department: al.allocatedToDepartment?.name || '-',
        assignedTo: al.allocatedToUser?.fullName || 'Department Pool',
        quantity: al.quantity,
        allocationDate: al.allocationDate?.toISOString().slice(0, 10),
        status: al.status,
      }));
      break;
    }

    case 'utilization': {
      const q = { organization: orgId };
      if (effectiveDeptId) q.department = effectiveDeptId;
      const assets = await Asset.find(q).populate('department', 'name').lean();
      rows = assets.map((a) => {
        const utilizationPct =
          a.totalQuantity > 0 ? Math.round((a.allocatedQuantity / a.totalQuantity) * 100) : 0;
        return {
          assetTag: a.assetTag,
          name: a.name,
          category: a.category,
          department: a.department?.name || 'Unassigned',
          totalQuantity: a.totalQuantity,
          allocatedQuantity: a.allocatedQuantity,
          utilizationPct: `${utilizationPct}%`,
        };
      });
      break;
    }

    case 'idle-assets': {
      const q = { organization: orgId, status: 'Available', allocatedQuantity: 0 };
      if (effectiveDeptId) q.department = effectiveDeptId;
      const assets = await Asset.find(q).populate('department', 'name').lean();
      rows = assets.map((a) => ({
        assetTag: a.assetTag,
        name: a.name,
        category: a.category,
        department: a.department?.name || 'Unassigned',
        location: a.location,
        availableQuantity: a.availableQuantity,
        condition: a.condition,
      }));
      break;
    }

    case 'maintenance': {
      const q = { organization: orgId };
      if (Object.keys(dateFilter).length) q.reportedDate = dateFilter;
      const items = await Maintenance.find(q)
        .populate('asset', 'assetTag name category')
        .populate('reportedBy', 'fullName')
        .sort({ reportedDate: -1 })
        .lean();
      rows = items.map((m) => ({
        assetTag: m.asset?.assetTag || '-',
        assetName: m.asset?.name || '-',
        issueTitle: m.issueTitle,
        priority: m.priority,
        status: m.status,
        reportedBy: m.reportedBy?.fullName || '-',
        technician: m.technicianName || '-',
        cost: m.cost || 0,
        reportedDate: m.reportedDate?.toISOString().slice(0, 10),
      }));
      break;
    }

    case 'retirement': {
      const q = { organization: orgId, status: { $in: ['Retired', 'Disposed', 'Lost'] } };
      if (effectiveDeptId) q.department = effectiveDeptId;
      const assets = await Asset.find(q).populate('department', 'name').lean();
      rows = assets.map((a) => ({
        assetTag: a.assetTag,
        name: a.name,
        category: a.category,
        department: a.department?.name || '-',
        status: a.status,
        condition: a.condition,
        unitPrice: a.unitPrice,
      }));
      break;
    }

    case 'bookings': {
      const q = { organization: orgId };
      if (effectiveDeptId) q.department = effectiveDeptId;
      if (Object.keys(dateFilter).length) q.startTime = dateFilter;
      const bookings = await Booking.find(q)
        .populate('asset', 'assetTag name')
        .populate('bookedBy', 'fullName')
        .populate('department', 'name')
        .sort({ startTime: -1 })
        .lean();
      rows = bookings.map((b) => ({
        resource: b.asset?.name || '-',
        assetTag: b.asset?.assetTag || '-',
        bookedBy: b.bookedBy?.fullName || '-',
        department: b.department?.name || '-',
        startTime: b.startTime?.toISOString().slice(0, 16).replace('T', ' '),
        endTime: b.endTime?.toISOString().slice(0, 16).replace('T', ' '),
        purpose: b.purpose,
        status: b.status,
      }));
      break;
    }

    case 'transfers': {
      const q = { organization: orgId };
      if (effectiveDeptId) {
        q.$or = [{ fromDepartment: effectiveDeptId }, { toDepartment: effectiveDeptId }];
      }
      if (Object.keys(dateFilter).length) q.createdAt = dateFilter;
      const transfers = await Transfer.find(q)
        .populate('asset', 'assetTag name')
        .populate('fromUser', 'fullName')
        .populate('toUser', 'fullName')
        .populate('fromDepartment', 'name')
        .populate('toDepartment', 'name')
        .sort({ createdAt: -1 })
        .lean();
      rows = transfers.map((t) => ({
        assetTag: t.asset?.assetTag || '-',
        assetName: t.asset?.name || '-',
        from: t.fromUser?.fullName || t.fromDepartment?.name || '-',
        to: t.toUser?.fullName || t.toDepartment?.name || '-',
        reason: t.reason,
        status: t.status,
        date: t.createdAt?.toISOString().slice(0, 10),
      }));
      break;
    }

    case 'audit-discrepancy': {
      const audits = await Audit.find({ organization: orgId })
        .populate('items.asset', 'assetTag name location')
        .sort({ createdAt: -1 })
        .lean();
      audits.forEach((audit) => {
        audit.items
          .filter((i) => ['Missing', 'Damaged', 'Not Found'].includes(i.status))
          .forEach((i) => {
            rows.push({
              auditTitle: audit.title,
              assetTag: i.asset?.assetTag || '-',
              assetName: i.asset?.name || '-',
              location: i.asset?.location || '-',
              expectedQty: i.expectedQuantity,
              verifiedQty: i.verifiedQuantity,
              discrepancyStatus: i.status,
              remarks: i.remarks || '-',
            });
          });
      });
      break;
    }

    default:
      throw new AppError(`Unknown report type: ${type}`, 400);
  }

  return sendSuccess(res, 200, 'Report generated', { type, rows, count: rows.length });
});

module.exports = { getReport };
