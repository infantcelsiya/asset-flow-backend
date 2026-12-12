const express = require('express');
const {
  createAsset,
  listAssets,
  getInventorySummary,
  getAssetDetails,
  updateAsset,
  addStock,
} = require('../controllers/assetController');
const { authenticate } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const { upload, setUploadFolder } = require('../middleware/uploadMiddleware');
const {
  createAssetSchema,
  updateAssetSchema,
  addStockSchema,
} = require('../validators/assetValidator');

const router = express.Router();

router.use(authenticate);

router.get('/summary', getInventorySummary);
router.get('/', listAssets);
router.get('/:id', getAssetDetails);

router.post(
  '/',
  authorizeRoles('Admin', 'Asset Manager'),
  setUploadFolder('assets'),
  upload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'documents', maxCount: 5 },
  ]),
  validate(createAssetSchema),
  createAsset
);

router.put(
  '/:id',
  authorizeRoles('Admin', 'Asset Manager'),
  setUploadFolder('assets'),
  upload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'documents', maxCount: 5 },
  ]),
  validate(updateAssetSchema),
  updateAsset
);

router.post(
  '/:id/stock',
  authorizeRoles('Admin', 'Asset Manager'),
  validate(addStockSchema),
  addStock
);

module.exports = router;
