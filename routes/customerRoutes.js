const express = require('express');

const {
    getDashboard,
    getCustomerProfile,
    updateCustomerProfile,
    getCustomerPlotOptions,
    getCustomerDesigns,
    getCustomerDesignDetails,
    getCustomerDesignFile,
    getMaterialCatalog,
    createCustomerProject,
    getCustomerProjects,
    getCustomerProjectDetails,
    addProjectRoom,
    updateProjectRoom,
    mergeProjectRooms,
    updateProjectWall,
    addProjectOpening,
    updateProjectOpening,
    deleteProjectOpening,
    saveProjectSharedWall,
    saveFloorPlanCustomization,
    updateProjectRoofSlab,
    updateProjectFinishing,
    saveProjectMaterialSelections,
    updateProjectLaborSelections,
    getProjectBill,
    refreshProjectBill,
    createCustomerOrder,
    getCustomerDeliveries,
    getCustomerDeliveryDetails,
} = require('../controllers/customerController');

const { authenticateToken } = require('../middleware/authMiddleware');

const router = express.Router();

const customerOnly = (req, res, next) => {
    if (req.user?.role?.toLowerCase() !== 'customer') {
        return res.status(403).json({
            success: false,
            message: 'Access denied. Customer account required.',
        });
    }
    next();
};

router.use(authenticateToken, customerOnly);

router.get('/dashboard', getDashboard);
router.get('/profile', getCustomerProfile);
router.put('/profile', updateCustomerProfile);

router.get('/plot-options', getCustomerPlotOptions);
router.get('/materials', getMaterialCatalog);

// Customer design gallery & details
router.get('/designs', getCustomerDesigns);
router.get('/designs/files/:fileId', getCustomerDesignFile);
router.get('/designs/:designId', getCustomerDesignDetails);

// Customer projects & customization
router.get('/projects', getCustomerProjects);
router.post('/projects', createCustomerProject);
router.get('/projects/:projectId', getCustomerProjectDetails);

router.post('/projects/:projectId/rooms', addProjectRoom);
router.put('/projects/:projectId/rooms/:projectRoomId', updateProjectRoom);
router.post('/projects/:projectId/rooms/merge', mergeProjectRooms);
router.put('/projects/:projectId/walls/:projectWallId', updateProjectWall);
router.post('/projects/:projectId/walls/:projectWallId/openings', addProjectOpening);
router.put('/projects/:projectId/openings/:projectOpeningId', updateProjectOpening);
router.delete('/projects/:projectId/openings/:projectOpeningId', deleteProjectOpening);
router.put('/projects/:projectId/shared-wall-connections', saveProjectSharedWall);
router.put('/projects/:projectId/floors/:floorNumber/save-plan', saveFloorPlanCustomization);
router.put('/projects/:projectId/floors/:floorNumber/roof-slab', updateProjectRoofSlab);
router.put('/projects/:projectId/floors/:floorNumber/finishing', updateProjectFinishing);
router.put('/projects/:projectId/material-selections', saveProjectMaterialSelections);
router.put('/projects/:projectId/labor-selections', updateProjectLaborSelections);

// Bill generation, vendor suggestion & live refresh
router.get('/projects/:projectId/bill', getProjectBill);
router.post('/projects/:projectId/bill/refresh', refreshProjectBill);

// Orders & deliveries
router.post('/projects/:projectId/orders', createCustomerOrder);
router.get('/deliveries', getCustomerDeliveries);
router.get('/deliveries/:orderId', getCustomerDeliveryDetails);

module.exports = router;
