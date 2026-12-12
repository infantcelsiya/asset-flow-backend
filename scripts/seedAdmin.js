const connectDB = require('../src/config/db');
const env = require('../src/config/env');
const Organization = require('../src/models/Organization');
const Department = require('../src/models/Department');
const User = require('../src/models/User');

const seedInitialAdmin = async () => {
  await connectDB();

  const orgName = process.env.SEED_ORG_NAME || 'AssetFlow Enterprise';
  const orgCode = process.env.SEED_ORG_CODE || 'AF-CORP';
  const adminEmail = process.env.SEED_ADMIN_EMAIL || 'admin@assetflow.com';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'Admin@123456';

  let org = await Organization.findOne({ code: orgCode });
  if (!org) {
    org = await Organization.create({ name: orgName, code: orgCode });
  }

  let dept = await Department.findOne({ organization: org._id, name: 'Administration' });
  if (!dept) {
    dept = await Department.create({
      name: 'Administration',
      code: 'ADMIN',
      description: 'Core administration department',
      organization: org._id,
    });
  }

  let admin = await User.findOne({ email: adminEmail });
  if (!admin) {
    admin = await User.create({
      fullName: 'System Administrator',
      email: adminEmail,
      phone: '+10000000000',
      password: adminPassword,
      role: 'Admin',
      organization: org._id,
      department: dept._id,
      status: 'Active',
    });
    org.createdBy = admin._id;
    await org.save();
    console.log(`Initial Admin seeded: ${adminEmail} / ${adminPassword}`);
  } else {
    console.log(`Admin already exists: ${adminEmail}`);
  }

  console.log(`Initial Admin Invitation Code (env): ${env.adminInvitationCode}`);
  process.exit(0);
};

seedInitialAdmin().catch((err) => {
  console.error('Seed error:', err);
  process.exit(1);
});
