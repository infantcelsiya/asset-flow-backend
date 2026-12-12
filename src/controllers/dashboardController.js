const Asset = require('../models/Asset');
const User = require('../models/User');
const Department = require('../models/Department');
const Allocation = require('../models/Allocation');
const Transfer = require('../models/Transfer');
const Booking = require('../models/Booking');
const Maintenance = require('../models/Maintenance');
const ActivityLog = require('../models/ActivityLog');
const Notification = require('../models/Notification');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/apiResponse');

const getDashboardData = asyncHandler(async (req, res) => {
  const orgId = req.user.organization._id;
  const role = req.user.role;
  const threshold = req.user.organization?.settings?.lowStockThreshold || 5;

  if (role === 'Admin') {
    const [
      totalAssets,
      availableAssets,
      allocatedAssets,
      maintenanceAssets,
      retiredAssets,
      totalEmployees,
      totalDepartments,
      activeBookings,
      pendingTransfers,
      pendingMaintenance,
      recentActivities,
      statusDistribution,
      departmentAllocation,
      monthlyAllocations,
      maintenanceStats,
      bookingAnalytics,
    ] = await Promise.all([
      Asset.countDocuments({ organization: orgId }),
      Asset.countDocuments({ organization: orgId, status: 'Available' }),
      Asset.countDocuments({ organization: orgId, status: 'Allocated' }),
      Asset.countDocuments({ organization: orgId, status: 'Under Maintenance' }),
      Asset.countDocuments({ organization: orgId, status: { $in: ['Retired', 'Disposed'] } }),
      User.countDocuments({ organization: orgId, status: 'Active' }),
      Department.countDocuments({ organization: orgId, isActive: true }),
      Booking.countDocuments({ organization: orgId, status: { $in: ['Upcoming', 'Ongoing'] } }),
      Transfer.countDocuments({ organization: orgId, status: { $in: ['Pending', 'Department Approved'] } }),
      Maintenance.countDocuments({ organization: orgId, status: 'Pending' }),
      ActivityLog.find({ organization: orgId })
        .populate('user', 'fullName role')
        .sort({ createdAt: -1 })
        .limit(10)
        .lean(),
      Asset.aggregate([
        { $match: { organization: orgId } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Allocation.aggregate([
        { $match: { organization: orgId, status: { $in: ['Active', 'Overdue'] }, allocatedToDepartment: { $ne: null } } },
        {
          $lookup: {
            from: 'departments',
            localField: 'allocatedToDepartment',
            foreignField: '_id',
            as: 'dept',
          },
        },
        { $unwind: '$dept' },
        { $group: { _id: '$dept.name', count: { $sum: '$quantity' } } },
      ]),
      Allocation.aggregate([
        { $match: { organization: orgId } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m', date: '$allocationDate' } },
            allocations: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 12 },
      ]),
      Maintenance.aggregate([
        { $match: { organization: orgId } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Booking.aggregate([
        { $match: { organization: orgId } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    return sendSuccess(res, 200, 'Admin dashboard retrieved', {
      stats: {
        totalAssets,
        availableAssets,
        allocatedAssets,
        maintenanceAssets,
        retiredAssets,
        totalEmployees,
        totalDepartments,
        activeBookings,
        pendingTransfers,
        pendingMaintenance,
      },
      recentActivities,
      charts: {
        statusDistribution: statusDistribution.map((s) => ({ name: s._id, value: s.count })),
        departmentAllocation: departmentAllocation.map((d) => ({ name: d._id, count: d.count })),
        monthlyAllocations: monthlyAllocations.map((m) => ({ month: m._id, count: m.allocations })),
        maintenanceStats: maintenanceStats.map((m) => ({ name: m._id, count: m.count })),
        bookingAnalytics: bookingAnalytics.map((b) => ({ name: b._id, count: b.count })),
      },
    });
  }

  if (role === 'Asset Manager') {
    const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const [
      totalAssets,
      availableAssets,
      allocatedAssets,
      lowStockAssets,
      pendingMaintenance,
      pendingTransfers,
      upcomingReturns,
      recentActivities,
    ] = await Promise.all([
      Asset.countDocuments({ organization: orgId }),
      Asset.countDocuments({ organization: orgId, status: 'Available' }),
      Asset.countDocuments({ organization: orgId, status: 'Allocated' }),
      Asset.find({ organization: orgId, trackingType: 'Bulk', availableQuantity: { $lte: threshold } })
        .select('assetTag name availableQuantity totalQuantity')
        .lean(),
      Maintenance.countDocuments({ organization: orgId, status: { $in: ['Pending', 'Approved', 'In Progress'] } }),
      Transfer.countDocuments({ organization: orgId, status: { $in: ['Pending', 'Department Approved'] } }),
      Allocation.find({
        organization: orgId,
        status: { $in: ['Active', 'Overdue'] },
        expectedReturnDate: { $lte: nextWeek, $ne: null },
      })
        .populate('asset', 'assetTag name')
        .populate('allocatedToUser', 'fullName')
        .sort({ expectedReturnDate: 1 })
        .limit(8)
        .lean(),
      ActivityLog.find({
        organization: orgId,
        module: { $in: ['asset', 'allocation', 'transfer', 'maintenance', 'audit'] },
      })
        .populate('user', 'fullName role')
        .sort({ createdAt: -1 })
        .limit(10)
        .lean(),
    ]);

    return sendSuccess(res, 200, 'Asset Manager dashboard retrieved', {
      stats: {
        totalAssets,
        availableAssets,
        allocatedAssets,
        lowStockCount: lowStockAssets.length,
        pendingMaintenance,
        pendingTransfers,
        upcomingReturnsCount: upcomingReturns.length,
      },
      lowStockAssets,
      upcomingReturns,
      recentActivities,
    });
  }

  if (role === 'Department Head') {
    const deptId = req.user.department?._id || null;
    const [
      departmentEmployees,
      departmentAssets,
      allocatedDeptAssets,
      pendingDeptTransfers,
      recentDeptBookings,
    ] = await Promise.all([
      User.countDocuments({ organization: orgId, department: deptId, status: 'Active' }),
      Asset.countDocuments({ organization: orgId, department: deptId }),
      Asset.countDocuments({ organization: orgId, department: deptId, status: 'Allocated' }),
      Transfer.countDocuments({
        organization: orgId,
        status: 'Pending',
        $or: [{ fromDepartment: deptId }, { toDepartment: deptId }],
      }),
      Booking.find({ organization: orgId, department: deptId })
        .populate('asset', 'assetTag name')
        .populate('bookedBy', 'fullName')
        .sort({ startTime: -1 })
        .limit(8)
        .lean(),
    ]);

    const utilizationRate =
      departmentAssets > 0 ? Math.round((allocatedDeptAssets / departmentAssets) * 100) : 0;

    return sendSuccess(res, 200, 'Department Head dashboard retrieved', {
      stats: {
        departmentEmployees,
        departmentAssets,
        allocatedDeptAssets,
        pendingDeptRequests: pendingDeptTransfers,
        utilizationRate,
      },
      recentDeptBookings,
    });
  }

  // Employee Dashboard — strictly personal fields
  const [
    myAllocations,
    myActiveBookings,
    myPendingTransfers,
    myMaintenanceRequests,
    recentNotifications,
  ] = await Promise.all([
    Allocation.find({
      organization: orgId,
      allocatedToUser: req.user._id,
      status: { $in: ['Active', 'Overdue'] },
    })
      .populate('asset', 'assetTag name category location')
      .sort({ expectedReturnDate: 1 })
      .lean(),
    Booking.find({
      organization: orgId,
      bookedBy: req.user._id,
      status: { $in: ['Upcoming', 'Ongoing'] },
    })
      .populate('asset', 'assetTag name location')
      .sort({ startTime: 1 })
      .lean(),
    Transfer.countDocuments({
      organization: orgId,
      requestedBy: req.user._id,
      status: { $in: ['Pending', 'Department Approved'] },
    }),
    Maintenance.find({
      organization: orgId,
      reportedBy: req.user._id,
    })
      .populate('asset', 'assetTag name')
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
    Notification.find({
      organization: orgId,
      recipient: req.user._id,
    })
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
  ]);

  const upcomingReturns = myAllocations.filter((a) => a.expectedReturnDate);

  return sendSuccess(res, 200, 'Employee dashboard retrieved', {
    stats: {
      allocatedAssetsCount: myAllocations.length,
      activeBookingsCount: myActiveBookings.length,
      pendingRequestsCount:
        myPendingTransfers +
        myMaintenanceRequests.filter((m) => m.status === 'Pending').length,
      maintenanceRequestsCount: myMaintenanceRequests.length,
    },
    myAllocations,
    myActiveBookings,
    upcomingReturns,
    myMaintenanceRequests,
    recentNotifications,
  });
});

module.exports = { getDashboardData };
