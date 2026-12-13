const { sql, poolPromise } = require('../config/db');
const { evaluateVendorsForItems } = require('./vendorSuggestionService');

const ASSUMPTIONS = {
    bricksPerCft: 13.5,
    brickWastage: 1.05,
    masonryMortarFraction: 0.25,
    masonryDryFactor: 1.33,
    masonryCementRatio: 1,
    masonrySandRatio: 6,
    concreteDryFactor: 1.54,
    concreteWastage: 1.03,
    concreteCementRatio: 1,
    concreteSandRatio: 2,
    concreteCrushRatio: 4,
    cementBagVolumeCft: 1.25,
    steelWastage: 1.05,
};

const round2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
const round3 = (v) => Math.round((Number(v) + Number.EPSILON) * 1000) / 1000;

function mapFinishingNameToMaterial(rawName, workCategory) {
    const n = String(rawName || '').trim().toLowerCase();
    const c = String(workCategory || '').trim().toLowerCase();

    if (c === 'flooring' || c === 'skirting') {
        if (n.includes('anti-skid') || n.includes("1'") || n.includes('1x1')) return "Tile 1' x 1' anti-skid";
        if (n.includes('marble')) return 'Marble (local)';
        return "Tile 2' x 2'";
    }
    if (c === 'wall tiles') {
        if (n.includes('12') && n.includes('18')) return 'Wall tile 12" x 18"';
        return 'Wall tile 8" x 12"';
    }
    if (c === 'wall paint') {
        if (n.includes('distemper')) return 'Distemper';
        if (n.includes('weather')) return 'Weather-shield paint';
        return 'Emulsion';
    }
    if (c === 'ceiling' || c === 'plaster') {
        return 'Plaster & fall ceiling';
    }
    if (c === 'doors' || c === 'doors area' || c === 'door paint') {
        if (n.includes('alum')) return 'Aluminium Door';
        return 'Wood Door';
    }
    if (c === 'windows' || c === 'windows area') {
        return 'Aluminium Window';
    }
    if (c === 'bathroom fittings' || c === 'kitchen fittings') {
        if (n.includes('commode') || n.includes('toilet') || n.includes('squat')) return 'Western Commode';
        if (n.includes('basin')) return 'Wash Basin';
        if (n.includes('sink')) return 'Kitchen Sink';
        return 'Shower & Mixer Set';
    }
    if (c === 'electrical fittings') {
        if (n.includes('fan')) return 'Ceiling Fan';
        if (n.includes('switch') || n.includes('socket')) return 'Switches & Sockets';
        return 'Panel Light';
    }
    return 'Emulsion';
}

/**
 * Computes Gray Structure + (optional) Finishing BOQ quantities for a DesignVersion.
 * Respects:
 *  - Shared wall thickness (9" vs 4.5")
 *  - Open walls (subtracts open length/entire shared wall from masonry & bricks)
 *  - Doors & Windows added/removed/resized on each wall (subtracts opening volume from masonry)
 */
async function computeVersionQuantities(pool, versionId, designId, billScope = 'gray') {
    const dataRes = await pool.request()
        .input('VersionID', sql.Int, versionId)
        .query(`
            SELECT ProjectFloorID, OriginalFloorID, FloorName, FloorNumber, WallHeight, NormalWallThickness
            FROM dbo.ProjectFloors
            WHERE VersionID = @VersionID
            ORDER BY FloorNumber;

            SELECT PR.ProjectRoomID, PR.ProjectFloorID, PR.RoomName, PR.RoomType, PR.Length, PR.Width, PR.IsActive
            FROM dbo.ProjectRooms PR
            INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PR.ProjectFloorID
            WHERE PF.VersionID = @VersionID AND PR.IsActive = 1;

            SELECT PW.ProjectWallID, PW.ProjectFloorID, PW.WallName, PW.Length, PW.Height, PW.Thickness, PW.SharedThickness, PW.IsActive
            FROM dbo.ProjectWalls PW
            INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PW.ProjectFloorID
            WHERE PF.VersionID = @VersionID AND PW.IsActive = 1;

            SELECT PO.ProjectOpeningID, PO.ProjectWallID, PO.OpeningType, PO.OpeningName, PO.Width, PO.Height, PO.Position
            FROM dbo.ProjectOpenings PO
            INNER JOIN dbo.ProjectWalls PW ON PW.ProjectWallID = PO.ProjectWallID
            INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PW.ProjectFloorID
            WHERE PF.VersionID = @VersionID AND PW.IsActive = 1 AND PO.IsActive = 1;

            SELECT PRW.ProjectRoomID, PRW.ProjectWallID, PRW.WallCode, PRW.SharedLength, PRW.IsOpen
            FROM dbo.ProjectRoomWalls PRW
            INNER JOIN dbo.ProjectWalls PW ON PW.ProjectWallID = PRW.ProjectWallID
            INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PW.ProjectFloorID
            WHERE PF.VersionID = @VersionID;

            SELECT *
            FROM dbo.ProjectSharedWallConnections
            WHERE VersionID = @VersionID;

            SELECT PRS.*
            FROM dbo.ProjectRoofSlabs PRS
            INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PRS.ProjectFloorID
            WHERE PF.VersionID = @VersionID;

            SELECT PRF.*, PR.Length AS RoomLength, PR.Width AS RoomWidth, PR.RoomType, PF.FloorNumber
            FROM dbo.ProjectRoomFinishing PRF
            INNER JOIN dbo.ProjectRooms PR ON PR.ProjectRoomID = PRF.ProjectRoomID
            INNER JOIN dbo.ProjectFloors PF ON PF.ProjectFloorID = PRF.ProjectFloorID
            WHERE PF.VersionID = @VersionID AND PR.IsActive = 1;
        `);

    const [floors, rooms, walls, openings, roomWalls, sharedConns, slabs, roomFinishings] =
        dataRes.recordsets;

    const origRes = await pool.request()
        .input('DesignID', sql.Int, designId)
        .query(`
            SELECT DB.*, DF.FloorNumber
            FROM dbo.DesignBeams DB
            INNER JOIN dbo.DesignWalls DW ON DW.WallID = DB.WallID
            INNER JOIN dbo.DesignFloors DF ON DF.FloorID = DW.FloorID
            WHERE DF.DesignID = @DesignID;

            SELECT DP.*, DF.FloorNumber
            FROM dbo.DesignPillars DP
            LEFT JOIN dbo.DesignRooms DR ON DR.RoomID = DP.RoomID
            LEFT JOIN dbo.DesignWalls DW ON DW.WallID = DP.WallID
            INNER JOIN dbo.DesignFloors DF ON DF.FloorID = COALESCE(DR.FloorID, DW.FloorID)
            WHERE DF.DesignID = @DesignID;
        `);
    const origBeams = origRes.recordsets[0] || [];
    const origPillars = origRes.recordsets[1] || [];

    const grayItems = [];
    const finishingMap = new Map();

    const addFinishing = (floorNumber, workCategory, rawMaterialName, qty, unit) => {
        const q = Number(qty);
        if (!Number.isFinite(q) || q <= 0 || !rawMaterialName) return;
        const canonicalName = mapFinishingNameToMaterial(rawMaterialName, workCategory);
        const key = `${floorNumber}|${canonicalName}|${unit}`;
        const cur = finishingMap.get(key) || {
            floorNumber,
            billSection: 'Finishing',
            workCategory,
            materialName: canonicalName,
            displayName: String(rawMaterialName).trim(),
            requiredQuantity: 0,
            unit,
        };
        cur.requiredQuantity = round3(cur.requiredQuantity + q);
        finishingMap.set(key, cur);
    };

    for (const floor of floors) {
        const floorWalls = walls.filter((w) => w.ProjectFloorID === floor.ProjectFloorID);
        const floorRooms = rooms.filter((r) => r.ProjectFloorID === floor.ProjectFloorID);
        const floorSlab = slabs.find((s) => s.ProjectFloorID === floor.ProjectFloorID);
        const floorHeight = Number(floor.WallHeight || 10);

        let grossWallVolume = 0;
        let openingVolume = 0;

        for (const w of floorWalls) {
            const len = Number(w.Length);
            const h = Number(w.Height || floorHeight);
            const thk = Number(w.SharedThickness || w.Thickness || floor.NormalWallThickness || 9);
            if (!(len > 0 && h > 0 && thk > 0)) continue;

            // Calculate open-wall deduction from ProjectSharedWallConnections & ProjectRoomWalls
            let openLength = 0;
            const connsForWall = sharedConns.filter(
                (c) => c.Wall1ID === w.ProjectWallID || c.Wall2ID === w.ProjectWallID
            );

            if (connsForWall.length > 0) {
                for (const c of connsForWall) {
                    if (c.Wall1ID === w.ProjectWallID && c.Room1IsOpen) {
                        openLength += c.Room1SharedLength != null ? Number(c.Room1SharedLength) : len;
                    } else if (c.Wall2ID === w.ProjectWallID && c.Room2IsOpen) {
                        openLength += c.Room2SharedLength != null ? Number(c.Room2SharedLength) : len;
                    }
                }
            } else {
                const rwOpen = roomWalls.filter(
                    (rw) => rw.ProjectWallID === w.ProjectWallID && rw.IsOpen
                );
                for (const rw of rwOpen) {
                    openLength += rw.SharedLength != null ? Number(rw.SharedLength) : len;
                }
            }

            const solidLength = Math.max(0, len - Math.min(len, openLength));
            const wallVol = solidLength * h * (thk / 12);
            grossWallVolume += wallVol;

            if (solidLength > 0) {
                const wallOpenings = openings.filter((o) => o.ProjectWallID === w.ProjectWallID);
                let thisWallOpeningVol = 0;
                for (const o of wallOpenings) {
                    const ow = Number(o.Width);
                    const oh = Number(o.Height);
                    if (ow > 0 && oh > 0) {
                        thisWallOpeningVol += ow * oh * (thk / 12);
                    }
                }
                openingVolume += Math.min(wallVol, thisWallOpeningVol);
            }
        }

        if (floorWalls.length === 0 && floorRooms.length > 0) {
            for (const r of floorRooms) {
                const perim = 2 * (Number(r.Length) + Number(r.Width));
                grossWallVolume += perim * floorHeight * (9 / 12);
            }
        }

        let beamConcreteVolume = 0;
        let wallBeamVolume = 0;
        for (const b of origBeams.filter((x) => x.FloorNumber === floor.FloorNumber)) {
            const bw = Number(b.WidthInches);
            const bd = Number(b.DepthInches);
            const span = Number(b.EndPosition) - Number(b.StartPosition);
            if (bw > 0 && bd > 0 && span > 0) {
                const vol = ((bw * bd) / 144) * span;
                beamConcreteVolume += vol;
                wallBeamVolume += vol;
            }
        }

        let pillarConcreteVolume = 0;
        let wallPillarVolume = 0;
        for (const p of origPillars.filter((x) => x.FloorNumber === floor.FloorNumber)) {
            const pw = Number(p.WidthInches);
            const pd = Number(p.DepthInches);
            if (pw > 0 && pd > 0 && floorHeight > 0) {
                const vol = ((pw * pd) / 144) * floorHeight;
                pillarConcreteVolume += vol;
                if (p.WallID !== null) wallPillarVolume += vol;
            }
        }

        const masonryVolume = Math.max(0, grossWallVolume - openingVolume - wallBeamVolume - wallPillarVolume);
        const bricks = masonryVolume * ASSUMPTIONS.bricksPerCft * ASSUMPTIONS.brickWastage;
        const dryMortar = masonryVolume * ASSUMPTIONS.masonryMortarFraction * ASSUMPTIONS.masonryDryFactor;
        const mRatio = ASSUMPTIONS.masonryCementRatio + ASSUMPTIONS.masonrySandRatio;
        const masonryCementBags =
            (dryMortar * ASSUMPTIONS.masonryCementRatio / mRatio) / ASSUMPTIONS.cementBagVolumeCft;
        const masonrySand = (dryMortar * ASSUMPTIONS.masonrySandRatio) / mRatio;

        let slabConcreteVolume = 0;
        let slabSteelKg = 0;
        const slabLen = Number(floorSlab?.Length || 0);
        const slabWid = Number(floorSlab?.Width || 0);
        const slabThk = Number(floorSlab?.SlabThickness || 5);
        const steelDia = Number(floorSlab?.SteelDiameter || 12);
        const steelSpacing = Number(floorSlab?.SteelSpacing || 6);

        if (slabLen > 0 && slabWid > 0 && slabThk > 0) {
            slabConcreteVolume = slabLen * slabWid * (slabThk / 12);
            if (steelSpacing > 0 && steelDia > 0) {
                const barsL = Math.ceil((slabWid * 12) / steelSpacing) + 1;
                const barsW = Math.ceil((slabLen * 12) / steelSpacing) + 1;
                const totalFt = barsL * slabLen + barsW * slabWid;
                const totalM = totalFt * 0.3048;
                const kgPerM = (steelDia * steelDia) / 162;
                slabSteelKg = totalM * kgPerM * ASSUMPTIONS.steelWastage;
            }
        }

        const totalRcc = slabConcreteVolume + beamConcreteVolume + pillarConcreteVolume;
        const dryConcrete = totalRcc * ASSUMPTIONS.concreteDryFactor * ASSUMPTIONS.concreteWastage;
        const cRatio = ASSUMPTIONS.concreteCementRatio + ASSUMPTIONS.concreteSandRatio + ASSUMPTIONS.concreteCrushRatio;
        const concreteCementBags =
            (dryConcrete * ASSUMPTIONS.concreteCementRatio / cRatio) / ASSUMPTIONS.cementBagVolumeCft;
        const concreteSand = (dryConcrete * ASSUMPTIONS.concreteSandRatio) / cRatio;
        const concreteCrush = (dryConcrete * ASSUMPTIONS.concreteCrushRatio) / cRatio;

        const floorGray = [
            { materialName: 'Bricks', requiredQuantity: round3(bricks), unit: 'Pcs' },
            { materialName: 'Cement', requiredQuantity: round3(masonryCementBags + concreteCementBags), unit: 'Bags' },
            { materialName: 'Sand', requiredQuantity: round3(masonrySand + concreteSand), unit: 'Cft' },
            { materialName: 'Crush', requiredQuantity: round3(concreteCrush), unit: 'Cft' },
            { materialName: 'Steel', requiredQuantity: round3(slabSteelKg), unit: 'Kg' },
        ];

        for (const item of floorGray) {
            if (item.requiredQuantity > 0) {
                grayItems.push({
                    floorNumber: floor.FloorNumber,
                    billSection: 'GrayStructure',
                    workCategory: 'Gray Structure',
                    materialName: item.materialName,
                    displayName: item.materialName,
                    requiredQuantity: item.requiredQuantity,
                    unit: item.unit,
                });
            }
        }

        if (billScope === 'full') {
            const floorFinishings = roomFinishings.filter((rf) => rf.FloorNumber === floor.FloorNumber);

            // Calculate actual net wall paint area per room using roomWalls & openings (like architectFinishingController.js)
            const wallOpeningsMap = new Map();
            for (const o of openings) {
                const area = (Number(o.Width) || 0) * (Number(o.Height) || 0);
                wallOpeningsMap.set(o.ProjectWallID, (wallOpeningsMap.get(o.ProjectWallID) || 0) + area);
            }

            const wallById = new Map(floorWalls.map((w) => [w.ProjectWallID, w]));

            for (const rf of floorFinishings) {
                const area = Number(rf.RoomLength) * Number(rf.RoomWidth);
                const perim = 2 * (Number(rf.RoomLength) + Number(rf.RoomWidth));

                if (rf.FlooringMaterial) {
                    addFinishing(floor.FloorNumber, 'Flooring', rf.FlooringMaterial, area, 'sq ft');
                }
                if (rf.SkirtingMaterial) {
                    const skirtMat =
                        rf.SkirtingMaterial === 'Same as floor'
                            ? rf.FlooringMaterial || 'Marble (local)'
                            : rf.SkirtingMaterial;
                    addFinishing(floor.FloorNumber, 'Skirting', skirtMat, perim, 'linear ft');
                }
                if (rf.CeilingType) {
                    addFinishing(floor.FloorNumber, 'Ceiling', rf.CeilingType, area, 'sq ft');
                }
                if (Number(rf.WallTileHeight) > 0 && rf.WallTileMaterial) {
                    addFinishing(floor.FloorNumber, 'Wall Tiles', rf.WallTileMaterial, perim * Number(rf.WallTileHeight), 'sq ft');
                }
                if (rf.WallPaint) {
                    const rWallLinks = roomWalls.filter((rw) => rw.ProjectRoomID === rf.ProjectRoomID);
                    let netPaintArea = 0;
                    if (rWallLinks.length > 0) {
                        for (const rw of rWallLinks) {
                            const w = wallById.get(rw.ProjectWallID);
                            if (!w) continue;
                            const conn = sharedConns.find(
                                (c) =>
                                    (c.Wall1ID === w.ProjectWallID && c.Room1IsOpen) ||
                                    (c.Wall2ID === w.ProjectWallID && c.Room2IsOpen)
                            );
                            if (rw.IsOpen || conn) continue;
                            const wLen = Number(rw.SharedLength || w.Length || 0);
                            const wH = Number(w.Height || floorHeight);
                            const opArea = wallOpeningsMap.get(w.ProjectWallID) || 0;
                            netPaintArea += Math.max(0, wLen * wH - opArea);
                        }
                    } else {
                        netPaintArea = perim * floorHeight;
                    }
                    addFinishing(floor.FloorNumber, 'Wall Paint', rf.WallPaint, netPaintArea, 'sq ft');
                }
                if (Number(rf.Lights) > 0) addFinishing(floor.FloorNumber, 'Electrical Fittings', 'Panel Light', rf.Lights, 'pcs');
                if (Number(rf.Fans) > 0) addFinishing(floor.FloorNumber, 'Electrical Fittings', 'Ceiling Fan', rf.Fans, 'pcs');
                if ((Number(rf.Switches) || 0) + (Number(rf.Sockets) || 0) > 0) {
                    addFinishing(
                        floor.FloorNumber,
                        'Electrical Fittings',
                        'Switches & Sockets',
                        (Number(rf.Switches) || 0) + (Number(rf.Sockets) || 0),
                        'pcs'
                    );
                }
                if (Number(rf.ExhaustFans) > 0) addFinishing(floor.FloorNumber, 'Electrical Fittings', 'Ceiling Fan', rf.ExhaustFans, 'pcs');
                if (Number(rf.ToiletQuantity) > 0) addFinishing(floor.FloorNumber, 'Bathroom Fittings', 'Western Commode', rf.ToiletQuantity, 'pcs');
                if (Number(rf.WashBasinQuantity) > 0) addFinishing(floor.FloorNumber, 'Bathroom Fittings', 'Wash Basin', rf.WashBasinQuantity, 'pcs');
                if ((Number(rf.ShowerQuantity) || 0) + (Number(rf.HandBidetQuantity) || 0) > 0) {
                    addFinishing(
                        floor.FloorNumber,
                        'Bathroom Fittings',
                        'Shower & Mixer Set',
                        (Number(rf.ShowerQuantity) || 0) + (Number(rf.HandBidetQuantity) || 0),
                        'pcs'
                    );
                }
                if (Number(rf.KitchenSinkQuantity) > 0) addFinishing(floor.FloorNumber, 'Kitchen Fittings', 'Kitchen Sink', rf.KitchenSinkQuantity, 'pcs');
            }

            const floorWallIds = new Set(floorWalls.map((w) => w.ProjectWallID));
            const floorOpenings = openings.filter((o) => floorWallIds.has(o.ProjectWallID));
            const doorCount = floorOpenings.filter((o) => String(o.OpeningType).toLowerCase() === 'door').length;
            const windowCount = floorOpenings.filter((o) => String(o.OpeningType).toLowerCase() === 'window').length;

            if (doorCount > 0) addFinishing(floor.FloorNumber, 'Doors', 'Wood Door', doorCount, 'pcs');
            if (windowCount > 0) addFinishing(floor.FloorNumber, 'Windows', 'Aluminium Window', windowCount, 'pcs');
        }
    }

    return billScope === 'full' ? [...grayItems, ...finishingMap.values()] : grayItems;
}

/**
 * Generates or refreshes a full vendor-priced BOQ Bill for a project.
 */
async function generateOrRefreshProjectBill({
    projectId,
    customerId,
    preferredVendorId = null,
    preferredVendorByCategory = null,
    billScope = null,
    isRefresh = false,
}) {
    const pool = await poolPromise;

    const projRes = await pool.request()
        .input('ProjectID', sql.Int, projectId)
        .input('CustomerID', sql.Int, customerId)
        .query(`
            SELECT TOP 1
                CP.ProjectID,
                CP.DesignID,
                CP.ProjectName,
                CP.ProjectStatus,
                CU.City AS CustomerCity,
                CU.Address AS CustomerAddress,
                CU.Latitude AS CustomerLat,
                CU.Longitude AS CustomerLng,
                DV.VersionID,
                DV.VersionNumber
            FROM dbo.CustomerProjects CP
            INNER JOIN dbo.CustomerProfiles CU ON CU.CustomerID = CP.CustomerID
            INNER JOIN dbo.DesignVersions DV ON DV.ProjectID = CP.ProjectID
            WHERE CP.ProjectID = @ProjectID AND CP.CustomerID = @CustomerID
            ORDER BY DV.VersionNumber DESC, DV.VersionID DESC;
        `);

    const project = projRes.recordset[0];
    if (!project) {
        throw new Error('Project not found for this customer.');
    }

    const prevBoqRes = await pool.request()
        .input('ProjectID', sql.Int, projectId)
        .input('VersionID', sql.Int, project.VersionID)
        .query(`
            SELECT TOP 1 *
            FROM dbo.BOQVersions
            WHERE ProjectID = @ProjectID AND VersionID = @VersionID
            ORDER BY BOQNumber DESC, BOQVersionID DESC;
        `);
    const prevBoq = prevBoqRes.recordset[0] || null;
    const effectiveScope =
        billScope === 'full' || billScope === 'gray'
            ? billScope
            : prevBoq?.BillScope === 'full'
              ? 'full'
              : 'gray';

    const catalogRes = await pool.request()
        .input('VersionID', sql.Int, project.VersionID)
        .query(`
            SELECT
                M.MaterialID,
                M.MaterialName,
                M.CategoryID,
                MC.CategoryName,
                M.Unit,
                MQ.QualityID,
                MQ.QualityName
            FROM dbo.Materials M
            INNER JOIN dbo.MaterialCategories MC ON MC.CategoryID = M.CategoryID
            INNER JOIN dbo.MaterialQualities MQ ON MQ.MaterialID = M.MaterialID
            WHERE M.IsActive = 1 AND MQ.IsActive = 1;

            SELECT MaterialID, QualityID
            FROM dbo.ProjectMaterialSelections
            WHERE VersionID = @VersionID;
        `);

    const allMatQuals = catalogRes.recordsets[0] || [];
    const userSelections = new Map();
    for (const s of catalogRes.recordsets[1] || []) {
        userSelections.set(s.MaterialID, s.QualityID);
    }

    const materialByName = new Map();
    const defaultQualityByMaterial = new Map();
    const qualityNameByPair = new Map();

    for (const row of allMatQuals) {
        materialByName.set(row.MaterialName.toLowerCase(), row);
        qualityNameByPair.set(`${row.MaterialID}:${row.QualityID}`, row.QualityName);
        if (!defaultQualityByMaterial.has(row.MaterialID) || row.QualityName === 'Class A') {
            defaultQualityByMaterial.set(row.MaterialID, row.QualityID);
        }
    }

    const rawItems = await computeVersionQuantities(pool, project.VersionID, project.DesignID, effectiveScope);

    const resolvedItems = [];
    for (const item of rawItems) {
        const mat = materialByName.get(String(item.materialName).toLowerCase());
        if (!mat) continue;

        const chosenQualityId = userSelections.get(mat.MaterialID) || defaultQualityByMaterial.get(mat.MaterialID);
        resolvedItems.push({
            materialId: mat.MaterialID,
            qualityId: chosenQualityId,
            qualityName: qualityNameByPair.get(`${mat.MaterialID}:${chosenQualityId}`) || 'Class A',
            categoryId: mat.CategoryID,
            categoryName: mat.CategoryName,
            materialName: mat.MaterialName,
            floorNumber: item.floorNumber,
            billSection: item.billSection,
            requiredQuantity: item.requiredQuantity,
            unit: item.unit || mat.Unit,
        });
    }

    let prevItemsMap = new Map();
    let effectivePreferredByCat = preferredVendorByCategory ? { ...preferredVendorByCategory } : {};
    if (prevBoq) {
        const prevItemsRes = await pool.request()
            .input('BOQVersionID', sql.Int, prevBoq.BOQVersionID)
            .query(`
                SELECT * FROM dbo.BOQItems WHERE BOQVersionID = @BOQVersionID;
                SELECT CategoryID, VendorID FROM dbo.BOQVendorSelections WHERE BOQVersionID = @BOQVersionID;
            `);
        for (const pi of prevItemsRes.recordsets[0] || []) {
            prevItemsMap.set(`${pi.MaterialID}:${pi.FloorNumber ?? 'all'}:${pi.BillSection || 'GrayStructure'}`, pi);
        }
        if (!preferredVendorByCategory && !preferredVendorId) {
            for (const bvs of prevItemsRes.recordsets[1] || []) {
                effectivePreferredByCat[bvs.CategoryID] = bvs.VendorID;
            }
        }
    }

    const evaluation = await evaluateVendorsForItems({
        items: resolvedItems,
        customerLocation: {
            city: project.CustomerCity,
            address: project.CustomerAddress,
            latitude: project.CustomerLat,
            longitude: project.CustomerLng,
        },
        preferredVendorId,
        preferredVendorByCategory: effectivePreferredByCat,
    });

    const chosenVendor = evaluation.activeVendor || evaluation.suggestedVendor;
    if (!chosenVendor) {
        throw new Error('No vendor pricing available to calculate bill.');
    }

    // Load floor areas + customer labor selections + fallback finishing vendor labor rates
    const floorLaborRes = await pool.request()
        .input('VersionID', sql.Int, project.VersionID)
        .query(`
            SELECT
                PF.FloorNumber,
                ISNULL(SUM(PR.Length * PR.Width), 0) AS RoomsAreaSqFt,
                MAX(ISNULL(PRS.Length * PRS.Width, 0)) AS SlabAreaSqFt
            FROM dbo.ProjectFloors PF
            LEFT JOIN dbo.ProjectRooms PR ON PR.ProjectFloorID = PF.ProjectFloorID AND PR.IsActive = 1
            LEFT JOIN dbo.ProjectRoofSlabs PRS ON PRS.ProjectFloorID = PF.ProjectFloorID
            WHERE PF.VersionID = @VersionID
            GROUP BY PF.FloorNumber
            ORDER BY PF.FloorNumber;

            SELECT *
            FROM dbo.ProjectLaborSelections
            WHERE VersionID = @VersionID;

            SELECT
                VLR.VendorID,
                VLR.CategoryID,
                MC.CategoryName,
                VP.ShopName,
                VLR.WorkScope,
                VLR.DehariRatePerDay,
                VLR.DehariHelperRatePerDay,
                VLR.ThekaRatePerSqFt,
                VLR.ThekaUnitLabel,
                VLR.Notes
            FROM dbo.VendorLaborRates VLR
            INNER JOIN dbo.VendorProfiles VP ON VP.VendorID = VLR.VendorID
            INNER JOIN dbo.Users U ON U.UserID = VP.UserID
            INNER JOIN dbo.MaterialCategories MC ON MC.CategoryID = VLR.CategoryID
            WHERE VLR.IsAvailable = 1 AND U.IsActive = 1;
        `);

    const floorRows = floorLaborRes.recordsets[0] || [];
    const savedLaborRows = floorLaborRes.recordsets[1] || [];
    const allVendorLaborRates = floorLaborRes.recordsets[2] || [];

    const floorAreas = { 0: 0, 1: 0 };
    let hasFirstFloor = false;
    for (const fr of floorRows) {
        const fl = Number(fr.FloorNumber) === 1 ? 1 : 0;
        if (fl === 1) hasFirstFloor = true;
        const rArea = Number(fr.RoomsAreaSqFt || 0);
        const sArea = Number(fr.SlabAreaSqFt || 0);
        floorAreas[fl] = round2(rArea > 0 ? rArea : sArea);
    }

    // Compute category & scope-level Dehari / Theka rates from selected category vendors
    const computeScopeVendorRates = (workScope) => {
        const activeCatVendors = (evaluation.categoryVendors || []).filter(
            (cv) => cv.workScope === workScope && cv.selectedVendor?.laborRate
        );
        if (activeCatVendors.length > 0) {
            const dehariSum = activeCatVendors.reduce(
                (s, cv) => s + Number(cv.selectedVendor.laborRate.dehariRatePerDay || 0),
                0
            );
            const helperSum = activeCatVendors.reduce(
                (s, cv) => s + Number(cv.selectedVendor.laborRate.dehariHelperRatePerDay || 0),
                0
            );
            const thekaSum = activeCatVendors.reduce(
                (s, cv) => s + Number(cv.selectedVendor.laborRate.thekaRatePerSqFt || 0),
                0
            );
            return {
                dehariRatePerDay: round2(dehariSum / activeCatVendors.length),
                dehariHelperRatePerDay: round2(helperSum / activeCatVendors.length),
                thekaRatePerSqFt: round2(thekaSum),
                vendors: activeCatVendors.map((cv) => ({
                    vendorId: cv.selectedVendor.vendorId,
                    shopName: cv.selectedVendor.shopName,
                    categoryId: cv.categoryId,
                    categoryName: cv.categoryName,
                    ...cv.selectedVendor.laborRate,
                })),
            };
        }

        // Fallback when Finishing bill hasn't been generated yet (scope='gray')
        const fallbackRows = allVendorLaborRates.filter((lr) => lr.WorkScope === workScope);
        const byCat = new Map();
        for (const lr of fallbackRows) {
            if (!byCat.has(lr.CategoryID)) byCat.set(lr.CategoryID, lr);
        }
        const unique = [...byCat.values()];
        if (unique.length === 0) {
            return { dehariRatePerDay: 0, dehariHelperRatePerDay: 0, thekaRatePerSqFt: 0, vendors: [] };
        }
        const dehariSum = unique.reduce((s, r) => s + Number(r.DehariRatePerDay || 0), 0);
        const helperSum = unique.reduce((s, r) => s + Number(r.DehariHelperRatePerDay || 0), 0);
        const thekaSum = unique.reduce((s, r) => s + Number(r.ThekaRatePerSqFt || 0), 0);
        return {
            dehariRatePerDay: round2(dehariSum / unique.length),
            dehariHelperRatePerDay: round2(helperSum / unique.length),
            thekaRatePerSqFt: round2(thekaSum),
            vendors: unique.map((lr) => ({
                vendorId: lr.VendorID,
                shopName: lr.ShopName,
                categoryId: lr.CategoryID,
                categoryName: lr.CategoryName,
                workScope: lr.WorkScope,
                dehariRatePerDay: Number(lr.DehariRatePerDay || 0),
                dehariHelperRatePerDay: Number(lr.DehariHelperRatePerDay || 0),
                thekaRatePerSqFt: Number(lr.ThekaRatePerSqFt || 0),
                thekaUnitLabel: lr.ThekaUnitLabel || 'sq ft',
                notes: lr.Notes || null,
            })),
        };
    };

    const scopeRates = {
        GrayStructure: computeScopeVendorRates('GrayStructure'),
        Finishing: computeScopeVendorRates('Finishing'),
    };

    const buildFloorLaborList = (workScope) => {
        const floorsToBuild = hasFirstFloor ? [0, 1] : [0];
        const rates = scopeRates[workScope];
        return floorsToBuild.map((flNum) => {
            const saved = savedLaborRows.find(
                (r) => r.WorkScope === workScope && Number(r.FloorNumber) === flNum
            );
            const laborMode = saved?.LaborMode || 'None';
            const workersCount = Math.max(1, Number(saved?.WorkersCount || 2));
            const daysCount = Math.max(1, Number(saved?.DaysCount || (workScope === 'GrayStructure' ? 18 : 14)));
            const helperCount = Math.max(0, Number(saved?.HelperCount ?? 2));
            const areaSqFt = floorAreas[flNum] || 0;

            let specificDehari = rates.dehariRatePerDay;
            let specificHelper = rates.dehariHelperRatePerDay;
            let specificTheka = rates.thekaRatePerSqFt;
            if (saved?.SelectedVendorID) {
                const chosenLr = allVendorLaborRates.find(
                    (lr) => lr.VendorID === Number(saved.SelectedVendorID) && lr.WorkScope === workScope
                );
                if (chosenLr) {
                    specificDehari = Number(chosenLr.DehariRatePerDay || 0);
                    specificHelper = Number(chosenLr.DehariHelperRatePerDay || 0);
                    specificTheka = Number(chosenLr.ThekaRatePerSqFt || 0);
                }
            }

            let appliedRate = 0;
            let calculatedAmount = 0;
            if (laborMode === 'Dehari') {
                appliedRate = specificDehari;
                calculatedAmount = round2((workersCount * specificDehari + helperCount * specificHelper) * daysCount);
            } else if (laborMode === 'Theka') {
                appliedRate = specificTheka;
                calculatedAmount = round2(areaSqFt * specificTheka);
            }

            return {
                workScope,
                floorNumber: flNum,
                floorLabel: flNum === 0 ? 'Ground Floor' : 'First Floor',
                laborMode,
                selectedVendorId: saved?.SelectedVendorID || null,
                workersCount,
                daysCount,
                helperCount,
                areaSqFt,
                vendorDehariRate: specificDehari,
                vendorHelperRate: specificHelper,
                vendorThekaRate: specificTheka,
                appliedRate,
                calculatedAmount,
            };
        });
    };

    const grayLaborFloors = buildFloorLaborList('GrayStructure');
    const finishingLaborFloors = buildFloorLaborList('Finishing');
    const grayLaborCost = round2(grayLaborFloors.reduce((s, x) => s + x.calculatedAmount, 0));
    const finishingLaborCost = round2(finishingLaborFloors.reduce((s, x) => s + x.calculatedAmount, 0));
    const totalLaborCost = round2(grayLaborCost + finishingLaborCost);

    const materialSubtotal = chosenVendor.materialSubtotal;
    const deliveryCharges = chosenVendor.deliveryCharges;
    const grandTotal = round2(materialSubtotal + deliveryCharges + totalLaborCost);

    chosenVendor.grandTotal = grandTotal;

    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
        let boqVersionId;
        const oldGrandTotal = prevBoq ? Number(prevBoq.TotalEstimatedCost) : grandTotal;

        let canUpdateInPlace = Boolean(isRefresh && prevBoq);
        if (canUpdateInPlace) {
            const linkedOrderRes = await new sql.Request(transaction)
                .input('BOQVersionID', sql.Int, prevBoq.BOQVersionID)
                .query(`
                    SELECT TOP 1 1 AS linked
                    FROM dbo.OrderItems OI
                    INNER JOIN dbo.BOQItems BI ON BI.BOQItemID = OI.BOQItemID
                    WHERE BI.BOQVersionID = @BOQVersionID;
                `);
            if (linkedOrderRes.recordset.length > 0) {
                canUpdateInPlace = false;
            }
        }

        if (canUpdateInPlace) {
            boqVersionId = prevBoq.BOQVersionID;
            await new sql.Request(transaction)
                .input('BOQVersionID', sql.Int, boqVersionId)
                .input('TotalMaterialCost', sql.Decimal(14, 2), materialSubtotal)
                .input('TotalEstimatedCost', sql.Decimal(14, 2), grandTotal)
                .input('SuggestedVendorID', sql.Int, evaluation.suggestedVendor?.vendorId || null)
                .input('SuggestionReason', sql.NVarChar(500), evaluation.suggestionReason)
                .input('BillScope', sql.NVarChar(20), effectiveScope)
                .input('GrayLaborCost', sql.Decimal(14, 2), grayLaborCost)
                .input('FinishingLaborCost', sql.Decimal(14, 2), finishingLaborCost)
                .input('TotalLaborCost', sql.Decimal(14, 2), totalLaborCost)
                .input('TotalDeliveryCharges', sql.Decimal(14, 2), deliveryCharges)
                .query(`
                    UPDATE dbo.BOQVersions
                    SET TotalMaterialCost = @TotalMaterialCost,
                        TotalEstimatedCost = @TotalEstimatedCost,
                        SuggestedVendorID = @SuggestedVendorID,
                        SuggestionReason = @SuggestionReason,
                        BillScope = @BillScope,
                        GrayLaborCost = @GrayLaborCost,
                        FinishingLaborCost = @FinishingLaborCost,
                        TotalLaborCost = @TotalLaborCost,
                        TotalDeliveryCharges = @TotalDeliveryCharges,
                        LastRefreshedAt = SYSDATETIME(),
                        BOQStatus = 'Generated'
                    WHERE BOQVersionID = @BOQVersionID;
                    DELETE FROM dbo.BOQItems WHERE BOQVersionID = @BOQVersionID;
                    DELETE FROM dbo.BOQVendorSelections WHERE BOQVersionID = @BOQVersionID;
                `);
        } else {
            const nextNum = prevBoq ? Number(prevBoq.BOQNumber) + 1 : 1;
            const insBoq = await new sql.Request(transaction)
                .input('ProjectID', sql.Int, projectId)
                .input('VersionID', sql.Int, project.VersionID)
                .input('BOQNumber', sql.Int, nextNum)
                .input('TotalMaterialCost', sql.Decimal(14, 2), materialSubtotal)
                .input('TotalEstimatedCost', sql.Decimal(14, 2), grandTotal)
                .input('SuggestedVendorID', sql.Int, evaluation.suggestedVendor?.vendorId || null)
                .input('SuggestionReason', sql.NVarChar(500), evaluation.suggestionReason)
                .input('BillScope', sql.NVarChar(20), effectiveScope)
                .input('GrayLaborCost', sql.Decimal(14, 2), grayLaborCost)
                .input('FinishingLaborCost', sql.Decimal(14, 2), finishingLaborCost)
                .input('TotalLaborCost', sql.Decimal(14, 2), totalLaborCost)
                .input('TotalDeliveryCharges', sql.Decimal(14, 2), deliveryCharges)
                .query(`
                    INSERT INTO dbo.BOQVersions (
                        ProjectID, VersionID, BOQNumber,
                        TotalMaterialCost, TotalEstimatedCost,
                        BOQStatus, SuggestedVendorID, LastRefreshedAt, SuggestionReason, BillScope,
                        GrayLaborCost, FinishingLaborCost, TotalLaborCost, TotalDeliveryCharges
                    )
                    OUTPUT INSERTED.BOQVersionID
                    VALUES (
                        @ProjectID, @VersionID, @BOQNumber,
                        @TotalMaterialCost, @TotalEstimatedCost,
                        'Generated', @SuggestedVendorID, SYSDATETIME(), @SuggestionReason, @BillScope,
                        @GrayLaborCost, @FinishingLaborCost, @TotalLaborCost, @TotalDeliveryCharges
                    );
                `);
            boqVersionId = insBoq.recordset[0].BOQVersionID;
        }

        // Persist per-category vendor selections
        for (const cv of evaluation.categoryVendors || []) {
            if (!cv.categoryId || !cv.selectedVendor?.vendorId) continue;
            await new sql.Request(transaction)
                .input('BOQVersionID', sql.Int, boqVersionId)
                .input('CategoryID', sql.Int, cv.categoryId)
                .input('VendorID', sql.Int, cv.selectedVendor.vendorId)
                .query(`
                    INSERT INTO dbo.BOQVendorSelections (BOQVersionID, CategoryID, VendorID)
                    VALUES (@BOQVersionID, @CategoryID, @VendorID);
                `);
        }

        const priceChanges = [];
        for (const qItem of chosenVendor.itemQuotes) {
            const prevKey = `${qItem.materialId}:${qItem.floorNumber ?? 'all'}:${qItem.billSection || 'GrayStructure'}`;
            const prevItem = prevItemsMap.get(prevKey);
            const previousRate = prevItem ? Number(prevItem.UnitRate) : qItem.unitRate;

            if (isRefresh && prevItem && previousRate !== qItem.unitRate) {
                priceChanges.push({
                    materialName: qItem.materialName,
                    qualityName: qItem.qualityName,
                    floorNumber: qItem.floorNumber,
                    previousRate,
                    newRate: qItem.unitRate,
                    rateDifference: round2(qItem.unitRate - previousRate),
                });
            }

            await new sql.Request(transaction)
                .input('BOQVersionID', sql.Int, boqVersionId)
                .input('MaterialID', sql.Int, qItem.materialId)
                .input('QualityID', sql.Int, qItem.qualityId)
                .input('SelectedVendorMaterialID', sql.Int, qItem.vendorMaterialId)
                .input('SelectedVendorID', sql.Int, qItem.vendorId)
                .input('ItemDescription', sql.NVarChar(250), `${qItem.materialName} (${qItem.qualityName})`)
                .input('RequiredQuantity', sql.Decimal(14, 3), qItem.requiredQuantity)
                .input('Unit', sql.NVarChar(30), qItem.unit)
                .input('UnitRate', sql.Decimal(14, 2), qItem.unitRate)
                .input('TotalAmount', sql.Decimal(14, 2), qItem.totalAmount)
                .input('FloorNumber', sql.Int, qItem.floorNumber)
                .input('BillSection', sql.NVarChar(30), qItem.billSection)
                .input('PreviousUnitRate', sql.Decimal(14, 2), previousRate)
                .query(`
                    INSERT INTO dbo.BOQItems (
                        BOQVersionID, MaterialID, QualityID,
                        SelectedVendorMaterialID, SelectedVendorID,
                        ItemDescription, RequiredQuantity, Unit,
                        UnitRate, TotalAmount, FloorNumber, BillSection, PreviousUnitRate
                    )
                    VALUES (
                        @BOQVersionID, @MaterialID, @QualityID,
                        @SelectedVendorMaterialID, @SelectedVendorID,
                        @ItemDescription, @RequiredQuantity, @Unit,
                        @UnitRate, @TotalAmount, @FloorNumber, @BillSection, @PreviousUnitRate
                    );
                `);
        }

        await transaction.commit();

        // Check which material categories already have active orders for this project
        const ordCatRes = await pool.request()
            .input('ProjectID', sql.Int, projectId)
            .query(`
                SELECT DISTINCT
                    M.CategoryID,
                    O.OrderID,
                    O.OrderNumber,
                    O.OrderStatus,
                    VP.ShopName AS VendorShopName
                FROM dbo.Orders O
                INNER JOIN dbo.BOQVersions BV ON BV.BOQVersionID = O.BOQVersionID
                INNER JOIN dbo.OrderItems OI ON OI.OrderID = O.OrderID
                INNER JOIN dbo.Materials M ON M.MaterialID = OI.MaterialID
                INNER JOIN dbo.VendorProfiles VP ON VP.VendorID = O.VendorID
                WHERE BV.ProjectID = @ProjectID
                  AND O.OrderStatus NOT IN ('Rejected', 'Cancelled')
                ORDER BY O.OrderID DESC;
            `);
        const orderedByCat = new Map();
        for (const r of ordCatRes.recordset || []) {
            if (!orderedByCat.has(Number(r.CategoryID))) {
                orderedByCat.set(Number(r.CategoryID), {
                    orderId: r.OrderID,
                    orderNumber: r.OrderNumber,
                    orderStatus: r.OrderStatus,
                    vendorShopName: r.VendorShopName,
                });
            }
        }
        for (const cv of evaluation.categoryVendors || []) {
            const existingOrder = orderedByCat.get(Number(cv.categoryId));
            cv.alreadyOrdered = Boolean(existingOrder);
            cv.activeOrder = existingOrder || null;
        }

        return formatBillResponse({
            boqVersionId,
            billScope: effectiveScope,
            project,
            chosenVendor,
            evaluation,
            priceChanges,
            oldGrandTotal,
            isRefresh,
            labor: {
                grayStructure: grayLaborFloors,
                finishing: finishingLaborFloors,
                grayLaborCost,
                finishingLaborCost,
                totalLaborCost,
                vendorRatesByScope: scopeRates,
                floorAreas,
            },
        });
    } catch (err) {
        try {
            await transaction.rollback();
        } catch {}
        throw err;
    }
}

function formatBillResponse({
    boqVersionId,
    billScope,
    project,
    chosenVendor,
    evaluation,
    priceChanges = [],
    oldGrandTotal = null,
    isRefresh = false,
    labor = null,
}) {
    const items = chosenVendor.itemQuotes || [];

    const groupBySection = (sectionName) => {
        const sectionItems = items.filter((i) => i.billSection === sectionName);
        const groundFloor = sectionItems.filter((i) => i.floorNumber === 0);
        const firstFloor = sectionItems.filter((i) => i.floorNumber === 1);
        const groundFloorTotal = round2(groundFloor.reduce((s, i) => s + i.totalAmount, 0));
        const firstFloorTotal = round2(firstFloor.reduce((s, i) => s + i.totalAmount, 0));

        const totalsMap = new Map();
        for (const it of sectionItems) {
            const key = `${it.materialId}|${it.unit}`;
            const cur = totalsMap.get(key) || {
                materialId: it.materialId,
                materialName: it.materialName,
                qualityName: it.qualityName,
                unit: it.unit,
                totalQuantity: 0,
                totalAmount: 0,
            };
            cur.totalQuantity = round3(cur.totalQuantity + it.requiredQuantity);
            cur.totalAmount = round2(cur.totalAmount + it.totalAmount);
            totalsMap.set(key, cur);
        }

        return {
            groundFloor,
            firstFloor,
            groundFloorTotal,
            firstFloorTotal,
            sectionTotal: round2(groundFloorTotal + firstFloorTotal),
            totals: [...totalsMap.values()],
        };
    };

    const grayStructure = groupBySection('GrayStructure');
    const finishing = groupBySection('Finishing');

    return {
        boqVersionId,
        billScope,
        projectId: project.ProjectID,
        versionId: project.VersionID,
        projectName: project.ProjectName,
        lastRefreshedAt: new Date().toISOString(),
        grayStructure,
        finishing,
        totals: {
            grayStructureCost: grayStructure.sectionTotal,
            finishingCost: finishing.sectionTotal,
            materialSubtotal: chosenVendor.materialSubtotal,
            deliveryCharges: chosenVendor.deliveryCharges,
            grayLaborCost: labor?.grayLaborCost || 0,
            finishingLaborCost: labor?.finishingLaborCost || 0,
            totalLaborCost: labor?.totalLaborCost || 0,
            grandTotal: chosenVendor.grandTotal,
        },
        labor,
        categoryVendors: evaluation.categoryVendors || [],
        suggestedVendor: evaluation.suggestedVendor
            ? {
                  ...evaluation.suggestedVendor,
                  itemQuotes: undefined,
              }
            : null,
        selectedVendor: {
            ...chosenVendor,
            itemQuotes: undefined,
        },
        suggestionReason: evaluation.suggestionReason,
        vendorComparison: evaluation.vendors.map((v) => ({
            vendorId: v.vendorId,
            shopName: v.shopName,
            city: v.city,
            shopAddress: v.shopAddress,
            phone: v.phone,
            distanceKm: v.distanceKm,
            distanceLabel: v.distanceLabel,
            sameCity: v.sameCity,
            coveragePercent: v.coveragePercent,
            materialSubtotal: v.materialSubtotal,
            deliveryCharges: v.deliveryCharges,
            grandTotal: v.grandTotal,
            isNearest: v.isNearest,
            isLowestPrice: v.isLowestPrice,
            isSuggested: v.isSuggested,
        })),
        refreshSummary: isRefresh
            ? {
                  refreshed: true,
                  updatedItemsCount: priceChanges.length,
                  priceChanges,
                  oldGrandTotal: oldGrandTotal ?? chosenVendor.grandTotal,
                  newGrandTotal: chosenVendor.grandTotal,
                  netDifference: round2(chosenVendor.grandTotal - (oldGrandTotal ?? chosenVendor.grandTotal)),
              }
            : null,
    };
}

module.exports = {
    computeVersionQuantities,
    generateOrRefreshProjectBill,
};
