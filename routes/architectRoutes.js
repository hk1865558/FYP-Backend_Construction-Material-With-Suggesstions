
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
    calculateDesignBOQ,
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

    // Pillar handlers
    addDesignPillar,
    updateDesignPillar,
    deleteDesignPillar,

    // Beam handlers
    addDesignBeam,
    updateDesignBeam,
    deleteDesignBeam,

    // Staircase handlers
    addDesignStaircase,
    updateDesignStaircase,
    deleteDesignStaircase,

    // Staircase flight handlers
    addDesignStairFlight,
    updateDesignStairFlight,
    deleteDesignStairFlight,
    saveSharedWallConnection
    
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

// ==========================================
// ARCHITECT PROFILE
// ==========================================

router.get('/profile', getArchitectProfile);
router.put('/profile', saveArchitectProfile);

// ==========================================
// HOUSE DESIGNS
// ==========================================

router.post('/designs', addHouseDesign);
router.get('/designs', getArchitectDesigns);

// IMPORTANT: Static route must come before /designs/:designId
router.put(
    '/designs/shared-wall-connections',
    saveSharedWallConnection
);

router.get('/designs/:designId', getDesignDetails);
router.put('/designs/:designId', updateHouseDesign);
router.patch('/designs/:designId/publish', publishHouseDesign);
router.delete('/designs/:designId', deleteHouseDesign);

// ==========================================
// FLOORS
// ==========================================

router.post('/designs/:designId/floors', addDesignFloor);

// ==========================================
// ROOMS
// ==========================================

router.post('/designs/floors/:floorId/rooms', addDesignRoom);

router.put(
    '/designs/rooms/:roomId',
    updateDesignRoom
);

// ==========================================
// WALLS
// ==========================================

router.post('/designs/floors/:floorId/walls', addDesignWall);

router.put(
    '/designs/walls/:wallId',
    updateDesignWall
);

// ==========================================
// DOORS AND WINDOWS
// ==========================================

router.post('/designs/walls/:wallId/openings', addDesignOpening);

router.put(
    '/designs/openings/:openingId',
    updateDesignOpening
);

router.delete(
    '/designs/openings/:openingId',
    deleteDesignOpening
);

// ==========================================
// ROOM-WALL RELATIONSHIPS
// ==========================================

router.post(
    '/designs/rooms/:roomId/walls/:wallId',
    linkRoomWall
);

router.delete(
    '/designs/rooms/:roomId/walls/:wallId',
    unlinkRoomWall
);

// ==========================================
// PILLARS
// ==========================================

router.post('/designs/pillars', addDesignPillar);

router.put(
    '/designs/pillars/:pillarId',
    updateDesignPillar
);

router.delete(
    '/designs/pillars/:pillarId',
    deleteDesignPillar
);

// ==========================================
// BEAMS
// ==========================================

router.post('/designs/beams', addDesignBeam);

router.put(
    '/designs/beams/:beamId',
    updateDesignBeam
);

router.delete(
    '/designs/beams/:beamId',
    deleteDesignBeam
);

// ==========================================
// STAIRCASES
// ==========================================

router.post(
    '/designs/floors/:floorId/staircases',
    addDesignStaircase
);

router.put(
    '/designs/staircases/:staircaseId',
    updateDesignStaircase
);

router.delete(
    '/designs/staircases/:staircaseId',
    deleteDesignStaircase
);

// ==========================================
// STAIRCASE FLIGHTS
// ==========================================

router.post(
    '/designs/staircases/:staircaseId/flights',
    addDesignStairFlight
);

router.put(
    '/designs/stair-flights/:flightId',
    updateDesignStairFlight
);

router.delete(
    '/designs/stair-flights/:flightId',
    deleteDesignStairFlight
);

// ==========================================
// DESIGN FILES
// ==========================================

router.post(
    '/designs/:designId/files',
    handleDesignUpload,
    uploadDesignFile
);

router.get(
    '/files/:fileId/download',
    downloadDesignFile
);

// ==========================================
// PLOT OPTIONS
// ==========================================

router.get('/plot-options', getPlotOptions);

// ==========================================
// AUTOMATIC HOUSE CONSTRUCTION BOQ
// ==========================================

// Retrieve calculated BOQ for both floors
router.get(
    '/designs/:designId/boq',
    getDesignBOQ
);

// Automatically calculate and save BOQ for both floors
router.post(
    '/designs/:designId/boq/calculate',
    calculateDesignBOQ
);
// ==========================================
// ROOF SLABS
// ==========================================

router.get(
    '/designs/:designId/roof-slabs',
    getDesignRoofSlabs
);

router.put(
    '/designs/:designId/roof-slabs',
    saveDesignRoofSlabs
);

// ==========================================
// SYNCHRONIZE DESIGN ROOMS
// ==========================================

router.post(
    '/designs/:designId/synchronize-rooms',
    synchronizeDesignRooms
);


module.exports = router;
