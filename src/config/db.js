const mongoose = require('mongoose');
const env = require('./env');

const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  try {
    const conn = await mongoose.connect(env.mongodbUri);
    console.log(`MongoDB connected: ${conn.connection.host}`);

    // Clean up any stale indexes (e.g. legacy branchId_1) not present in Mongoose schemas
    try {
      const collections = await conn.connection.db.listCollections().toArray();
      for (const col of collections) {
        const indexes = await conn.connection.db.collection(col.name).indexes();
        for (const idx of indexes) {
          if (idx.name && idx.name.includes('branchId')) {
            await conn.connection.db.collection(col.name).dropIndex(idx.name);
            console.log(`Dropped stale index ${idx.name} from ${col.name}`);
          }
        }
      }
    } catch (indexErr) {
      console.warn('Index cleanup warning:', indexErr.message);
    }

    return conn;
  } catch (error) {
    console.error('MongoDB connection error:', error.message);
    process.exit(1);
  }
};

module.exports = connectDB;
