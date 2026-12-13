const express = require('express');
const {
    getVendorDashboard,
    getVendorProfile,
    updateVendorProfile,
    getVendorCatalog,
    getVendorMaterials,
    upsertVendorMaterial,
    updateVendorMaterial,
    bulkUpdateVendorMaterials,
    getVendorOrders,
    getVendorOrderDetails,
    updateVendorOrderStatus,
    updateVendorDelivery,
    getVendorVehicles,
    createVendorVehicle,
    updateVendorVehicle,
    deleteVendorVehicle,
    getVendorLaborRates,
    upsertVendorLaborRates,
} = require('../controllers/vendorController');

const { authenticateToken, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(authenticateToken, authorizeRoles('Vendor'));

router.get('/dashboard', getVendorDashboard);
router.get('/profile', getVendorProfile);
router.put('/profile', updateVendorProfile);

router.get('/catalog', getVendorCatalog);
router.get('/materials', getVendorMaterials);
router.post('/materials', upsertVendorMaterial);
router.put('/materials/bulk', bulkUpdateVendorMaterials);
router.put('/materials/:vendorMaterialId', updateVendorMaterial);

router.get('/vehicles', getVendorVehicles);
router.post('/vehicles', createVendorVehicle);
router.put('/vehicles/:vehicleId', updateVendorVehicle);
router.delete('/vehicles/:vehicleId', deleteVendorVehicle);

router.get('/labor-rates', getVendorLaborRates);
router.put('/labor-rates', upsertVendorLaborRates);

router.get('/orders', getVendorOrders);
router.get('/orders/:orderId', getVendorOrderDetails);
router.patch('/orders/:orderId/status', updateVendorOrderStatus);
router.put('/orders/:orderId/delivery', updateVendorDelivery);

module.exports = router;
