    
const express = require('express');
const router = express.Router();

const {
    authenticateToken,
    authorizeRoles,
} = require('../middleware/authMiddleware');

const {
    getFloorFinishing,
    saveFloorFinishing,
    getFinishingBOQ,
    getFinishingPart2,
    saveFinishingPart2
} = require('../controllers/architectFinishingController');

router.use(
    authenticateToken,
    authorizeRoles('Architect')
);

// Ground Floor: floorNumber = 0
// First Floor: floorNumber = 1

router.get(
    '/designs/:designId/floors/:floorNumber/finishing',
    getFloorFinishing
);

router.put(
    '/designs/:designId/floors/:floorNumber/finishing',
    saveFloorFinishing
);

router.post(
    '/designs/:designId/finishing-boq/recalculate',
    getFinishingBOQ
);

router.get(
    '/designs/:designId/floors/:floorNumber/finishing-part2',
    getFinishingPart2
);

router.put(
    '/designs/:designId/floors/:floorNumber/finishing-part2',
    saveFinishingPart2
);

module.exports = router;
