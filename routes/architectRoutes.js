
const express = require('express');
const path = require('path');
const multer = require('multer');

const {
    getArchitectProfile,
    saveArchitectProfile,
    addHouseDesign,
    updateHouseDesign,
    getArchitectDesigns,
    getDesignDetails,
    publishHouseDesign,
    deleteHouseDesign,
    addDesignFloor,
    addDesignRoom,
    addDesignWall,
    addDesignOpening,
    linkRoomWall,
    uploadDesignFile,
    saveDesignBOQ,
    getDesignBOQ,
    getDesignRoofSlabs,
    saveDesignRoofSlabs,
    downloadDesignFile,
    getPlotOptions,
    updateDesignRoom,
    updateDesignWall,
    updateDesignOpening,
    unlinkRoomWall,
    deleteDesignOpening,
    synchronizeDesignRooms,
    saveDesignBOQBothFloors,
} = require('../controllers/architectController');

const {
    authenticateToken,
    authorizeRoles
} = require('../middleware/authMiddleware');

const allowedFileTypes = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.pdf': 'application/pdf'
};

const upload = multer({
    storage: multer.memoryStorage(),

    limits: {
        fileSize: 10 * 1024 * 1024
    },

    fileFilter: (req, file, cb) => {
        const extension = path
            .extname(file.originalname)
            .toLowerCase();

        const expectedMimeType = allowedFileTypes[extension];

        if (!expectedMimeType || file.mimetype !== expectedMimeType) {
            return cb(new Error(
                'Only JPG, JPEG, PNG, WEBP, and PDF files are allowed.'
            ));
        }

        cb(null, true);
    }
});

const handleDesignUpload = (req, res, next) => {
    upload.single('file')(req, res, (error) => {
        if (error instanceof multer.MulterError) {
            console.error('Multer upload error:', {
                code: error.code,
                field: error.field,
                message: error.message
            });

            if (error.code === 'LIMIT_FILE_SIZE') {
                return res.status(400).json({
                    success: false,
                    message: 'File size cannot exceed 10 MB.'
                });
            }

            if (error.code === 'LIMIT_UNEXPECTED_FILE') {
                return res.status(400).json({
                    success: false,
                    message: `Unexpected file field: ${error.field}. Use the field name "file" and upload only one file per request.`
                });
            }

            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        if (error) {
            console.error('File filter error:', error);

            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        next();
    });
};
const router = express.Router();

// Protect all architect routes
router.use(authenticateToken, authorizeRoles('Architect'));

// Architect profile
router.get('/profile', getArchitectProfile);
router.put('/profile', saveArchitectProfile);

// House designs
router.post('/designs', addHouseDesign);
router.get('/designs', getArchitectDesigns);
router.get('/designs/:designId', getDesignDetails);
router.put('/designs/:designId', updateHouseDesign);
router.patch('/designs/:designId/publish', publishHouseDesign);
router.delete('/designs/:designId', deleteHouseDesign);

// Add floors
router.post('/designs/:designId/floors', addDesignFloor);

// Add rooms
router.post('/designs/floors/:floorId/rooms', addDesignRoom);

// Add walls
router.post('/designs/floors/:floorId/walls', addDesignWall);

// Add doors and windows
router.post('/designs/walls/:wallId/openings', addDesignOpening);

// Link rooms and walls
router.post(
    '/designs/rooms/:roomId/walls/:wallId',
    linkRoomWall
);

// Upload design files
router.post(
    '/designs/:designId/files',
    handleDesignUpload,
    uploadDesignFile
);

// Save BOQ for a specific floor
// floorNumber: 0 = Ground Floor, 1 = First Floor
router.put(
    '/designs/:designId/boq/:floorNumber',
    saveDesignBOQ
);

// Retrieve BOQ for both floors
router.get(
    '/designs/:designId/boq',
    getDesignBOQ
);

// Roof slab details
router.get(
    '/designs/:designId/roof-slabs',
    getDesignRoofSlabs
);

router.put(
    '/designs/:designId/roof-slabs',
    saveDesignRoofSlabs
);

// Download design files
router.get(
    '/files/:fileId/download',
    downloadDesignFile
);

router.get('/plot-options', getPlotOptions);

// Update existing rooms
router.put(
    '/designs/rooms/:roomId',
    updateDesignRoom
);

// Update existing walls
router.put(
    '/designs/walls/:wallId',
    updateDesignWall
);

// Update existing doors and windows
router.put(
    '/designs/openings/:openingId',
    updateDesignOpening
);

// Remove room-wall relationships
router.delete(
    '/designs/rooms/:roomId/walls/:wallId',
    unlinkRoomWall
);

// Delete existing doors and windows
router.delete(
    '/designs/openings/:openingId',
    deleteDesignOpening
);

// Synchronize rooms for a specific design
router.post(
    '/designs/:designId/synchronize-rooms',
    synchronizeDesignRooms
);

router.get('/designs/:designId/boq', getDesignBOQ);

router.put('/designs/:designId/boq', saveDesignBOQBothFloors);

// Keep the existing floor-specific route.
router.put('/designs/:designId/boq/:floorNumber', saveDesignBOQ);

module.exports = router;
