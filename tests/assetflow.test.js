const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Department = require('../src/models/Department');
const Notification = require('../src/models/Notification');

describe('AssetFlow End-to-End API Tests', () => {
  const adminAgent = request.agent(app);
  const employeeAgent = request.agent(app);
  const managerAgent = request.agent(app);

  let orgCode;
  let deptId;
  let dept2Id;
  let employeeId;
  let managerId;
  let individualAssetId;
  let bulkAssetId;
  let bookableAssetId;
  let allocationId;

  test('GET /api/health returns 200 ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test('Rejects unauthorized Admin registration with invalid invitation code', async () => {
    const res = await request(app).post('/api/auth/admin/register').send({
      fullName: 'Fake Admin',
      email: 'fake@org.com',
      phone: '1234567890',
      organizationName: 'Acme Corp',
      invitationCode: 'WRONG-CODE',
      password: 'Password123!',
      confirmPassword: 'Password123!',
      acceptTerms: true,
    });
    expect(res.statusCode).toBe(403);
  });

  test('Allows Admin registration with valid initial invitation code', async () => {
    const res = await adminAgent.post('/api/auth/admin/register').send({
      fullName: 'Alice Admin',
      email: 'admin@acme.com',
      phone: '1234567890',
      organizationName: 'Acme Corp',
      organizationCode: 'ACME',
      invitationCode: 'TEST-ADMIN-CODE',
      password: 'Password123!',
      confirmPassword: 'Password123!',
      acceptTerms: true,
    });
    expect(res.statusCode).toBe(201);
    expect(res.body.data.user.role).toBe('Admin');
    orgCode = res.body.data.user.organization.code;
  });

  test('Rejects duplicate email registration', async () => {
    const res = await request(app).post('/api/auth/admin/register').send({
      fullName: 'Duplicate Admin',
      email: 'admin@acme.com',
      phone: '1234567890',
      organizationName: 'Acme Corp',
      organizationCode: 'ACME',
      invitationCode: 'TEST-ADMIN-CODE',
      password: 'Password123!',
      confirmPassword: 'Password123!',
      acceptTerms: true,
    });
    expect(res.statusCode).toBe(409);
  });

  test('Admin login works and rejects invalid credentials', async () => {
    const badRes = await request(app).post('/api/auth/admin/login').send({
      email: 'admin@acme.com',
      password: 'WrongPassword',
    });
    expect(badRes.statusCode).toBe(401);

    const goodRes = await adminAgent.post('/api/auth/admin/login').send({
      email: 'admin@acme.com',
      password: 'Password123!',
    });
    expect(goodRes.statusCode).toBe(200);
    expect(goodRes.body.data.user.role).toBe('Admin');
  });

  test('Protected route rejects unauthenticated access', async () => {
    const res = await request(app).get('/api/assets');
    expect(res.statusCode).toBe(401);
  });

  test('Admin creates departments and an Asset Manager', async () => {
    const d1 = await adminAgent.post('/api/org/departments').send({
      name: 'Engineering',
      code: 'ENG',
    });
    expect(d1.statusCode).toBe(201);
    deptId = d1.body.data.department._id;

    const d2 = await adminAgent.post('/api/org/departments').send({
      name: 'Operations',
      code: 'OPS',
    });
    expect(d2.statusCode).toBe(201);
    dept2Id = d2.body.data.department._id;

    const mgrRes = await adminAgent.post('/api/org/employees').send({
      fullName: 'Mike Manager',
      email: 'manager@acme.com',
      phone: '1234567891',
      password: 'Password123!',
      role: 'Asset Manager',
      departmentId: deptId,
    });
    expect(mgrRes.statusCode).toBe(201);
    managerId = mgrRes.body.data.employee.id;

    const mgrLogin = await managerAgent.post('/api/auth/login').send({
      email: 'manager@acme.com',
      password: 'Password123!',
    });
    expect(mgrLogin.statusCode).toBe(200);
  });

  test('Employee registration & login + RBAC enforcement', async () => {
    const reg = await employeeAgent.post('/api/auth/register').send({
      fullName: 'Bob Employee',
      email: 'bob@acme.com',
      phone: '1234567892',
      organizationIdentifier: orgCode,
      departmentId: deptId,
      password: 'Password123!',
      confirmPassword: 'Password123!',
      acceptTerms: true,
    });
    expect(reg.statusCode).toBe(201);
    expect(reg.body.data.user.role).toBe('Employee');
    employeeId = reg.body.data.user.id;

    const login = await employeeAgent.post('/api/auth/login').send({
      email: 'bob@acme.com',
      password: 'Password123!',
    });
    expect(login.statusCode).toBe(200);

    // Employee cannot create departments or assets
    const forbiddenDept = await employeeAgent.post('/api/org/departments').send({ name: 'Hacker' });
    expect(forbiddenDept.statusCode).toBe(403);

    const forbiddenAsset = await employeeAgent.post('/api/assets').send({
      name: 'Laptop',
      category: 'IT',
      trackingType: 'Individual',
      location: 'HQ',
    });
    expect(forbiddenAsset.statusCode).toBe(403);
  });

  test('Forgot password and reset password flow', async () => {
    const forgotRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'bob@acme.com' });
    expect(forgotRes.statusCode).toBe(200);

    const userDoc = await User.findById(employeeId).select('+resetPasswordToken');
    expect(userDoc.resetPasswordToken).toBeTruthy();

    // Non-existent token fails
    const badReset = await request(app)
      .post('/api/auth/reset-password/invalidtoken123')
      .send({ password: 'NewPassword123!', confirmPassword: 'NewPassword123!' });
    expect(badReset.statusCode).toBe(400);
  });

  test('Asset creation (Individual, Bulk, and Bookable)', async () => {
    const ind = await managerAgent.post('/api/assets').send({
      name: 'MacBook Pro 16',
      category: 'Laptops',
      trackingType: 'Individual',
      location: 'HQ Floor 2',
      serialNumber: 'SN-MBP-001',
      departmentId: deptId,
    });
    expect(ind.statusCode).toBe(201);
    expect(ind.body.data.asset.assetTag).toBe('AF-0001');
    individualAssetId = ind.body.data.asset._id;

    const bulk = await managerAgent.post('/api/assets').send({
      name: 'USB-C Hub',
      category: 'Accessories',
      trackingType: 'Bulk',
      totalQuantity: 5,
      availableQuantity: 5,
      location: 'Storage Room',
    });
    expect(bulk.statusCode).toBe(201);
    bulkAssetId = bulk.body.data.asset._id;

    const room = await managerAgent.post('/api/assets').send({
      name: 'Conference Room A',
      category: 'Meeting Rooms',
      trackingType: 'Individual',
      location: 'HQ Floor 1',
      isBookable: true,
    });
    expect(room.statusCode).toBe(201);
    bookableAssetId = room.body.data.asset._id;

    // Admin multipart/form-data bulk asset registration with PNG image
    const pngBuffer = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );
    const adminBulkWithImage = await adminAgent
      .post('/api/assets')
      .field('name', 'PRINTER')
      .field('category', 'SOFTWARE')
      .field('trackingType', 'Bulk')
      .field('totalQuantity', '7')
      .field('availableQuantity', '7')
      .field('location', 'AI LAB')
      .field('condition', 'Good')
      .field('unitPrice', '0')
      .field('departmentId', deptId)
      .field('purchaseDate', '2026-12-18')
      .field('description', 'RETURN WITH CARE')
      .field('isBookable', 'false')
      .attach('image', pngBuffer, 'printer.png');
    expect(adminBulkWithImage.statusCode).toBe(201);
    expect(adminBulkWithImage.body.data.asset.image).toMatch(/^\/uploads\/assets\/.+\.png$/);
  });

  test('Asset allocation, over-allocation prevention, notification, and return', async () => {
    // Over-allocation on bulk fails
    const overBulk = await managerAgent.post('/api/allocations').send({
      assetId: bulkAssetId,
      allocatedToUserId: employeeId,
      quantity: 10,
    });
    expect(overBulk.statusCode).toBe(409);

    // Valid allocation on individual succeeds
    const alloc = await managerAgent.post('/api/allocations').send({
      assetId: individualAssetId,
      allocatedToUserId: employeeId,
      quantity: 1,
    });
    expect(alloc.statusCode).toBe(201);
    allocationId = alloc.body.data.allocation._id;

    // Double allocation of individual fails
    const doubleAlloc = await managerAgent.post('/api/allocations').send({
      assetId: individualAssetId,
      allocatedToUserId: managerId,
      quantity: 1,
    });
    expect(doubleAlloc.statusCode).toBe(409);

    // Notification was created for employee
    const notifs = await Notification.find({ recipient: employeeId });
    expect(notifs.length).toBeGreaterThan(0);

    // Return asset restores availability
    const ret = await managerAgent.post(`/api/allocations/${allocationId}/return`).send({
      returnCondition: 'Good',
    });
    expect(ret.statusCode).toBe(200);
    expect(ret.body.data.allocation.status).toBe('Returned');
  });

  test('Transfer request and approval updates asset', async () => {
    const trReq = await employeeAgent.post('/api/transfers').send({
      assetId: individualAssetId,
      toDepartmentId: dept2Id,
      reason: 'Moving to Operations team',
    });
    expect(trReq.statusCode).toBe(201);
    const transferId = trReq.body.data.transfer._id;

    const trApprove = await managerAgent.post(`/api/transfers/${transferId}/review`).send({
      decision: 'approve',
      newLocation: 'Operations Wing',
    });
    expect(trApprove.statusCode).toBe(200);
    expect(trApprove.body.data.transfer.status).toBe('Transferred');
  });

  test('Shared resource booking prevents overlapping slots', async () => {
    const start1 = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const end1 = new Date(start1.getTime() + 60 * 60 * 1000);

    const b1 = await employeeAgent.post('/api/bookings').send({
      assetId: bookableAssetId,
      startTime: start1.toISOString(),
      endTime: end1.toISOString(),
      purpose: 'Sprint Planning',
    });
    expect(b1.statusCode).toBe(201);

    // Overlapping slot (starts 30 mins into b1) must be rejected with 409
    const start2 = new Date(start1.getTime() + 30 * 60 * 1000);
    const end2 = new Date(end1.getTime() + 30 * 60 * 1000);

    const b2 = await managerAgent.post('/api/bookings').send({
      assetId: bookableAssetId,
      startTime: start2.toISOString(),
      endTime: end2.toISOString(),
      purpose: 'Conflicting Sync',
    });
    expect(b2.statusCode).toBe(409);
  });

  test('Maintenance request and approval workflow', async () => {
    const mReq = await employeeAgent.post('/api/maintenance').send({
      assetId: individualAssetId,
      issueTitle: 'Keyboard backlight flickering',
      issueDescription: 'Keys flicker intermittently',
      priority: 'Medium',
    });
    expect(mReq.statusCode).toBe(201);
    const maintId = mReq.body.data.maintenance._id;

    const mApprove = await managerAgent.post(`/api/maintenance/${maintId}/review`).send({
      decision: 'approve',
    });
    expect(mApprove.statusCode).toBe(200);
    expect(mApprove.body.data.maintenance.status).toBe('Approved');

    const mResolve = await managerAgent.post(`/api/maintenance/${maintId}/progress`).send({
      status: 'Resolved',
      repairDetails: 'Replaced keyboard ribbon',
      cost: 45,
      fitForUse: true,
    });
    expect(mResolve.statusCode).toBe(200);
    expect(mResolve.body.data.maintenance.status).toBe('Resolved');
  });
});
