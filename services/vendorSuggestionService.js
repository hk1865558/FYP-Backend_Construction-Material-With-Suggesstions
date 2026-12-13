const { sql, poolPromise } = require('../config/db');

// Approximate coordinates for major cities in Pakistan for distance fallback
const CITY_COORDINATES = {
    rawalpindi: { lat: 33.5973, lng: 73.0479 },
    islamabad: { lat: 33.6844, lng: 73.0479 },
    lahore: { lat: 31.5204, lng: 74.3587 },
    karachi: { lat: 24.8607, lng: 67.0011 },
    peshawar: { lat: 34.0151, lng: 71.5249 },
    faisalabad: { lat: 31.4504, lng: 73.1350 },
    multan: { lat: 30.1575, lng: 71.5249 },
    gujranwala: { lat: 32.1877, lng: 74.1945 },
    sialkot: { lat: 32.4945, lng: 74.5229 },
    quetta: { lat: 30.1798, lng: 66.9750 },
    abbottabad: { lat: 34.1688, lng: 73.2215 },
    bahawalpur: { lat: 29.3544, lng: 71.6911 },
    sargodha: { lat: 32.0740, lng: 72.6861 },
    wah: { lat: 33.7715, lng: 72.7511 },
    taxila: { lat: 33.7463, lng: 72.8397 },
    chaklala: { lat: 33.5774, lng: 73.0956 },
    gujarat: { lat: 32.5731, lng: 74.1005 },
    gujrat: { lat: 32.5731, lng: 74.1005 },
    jhelum: { lat: 32.9425, lng: 73.7257 },
    mardan: { lat: 34.1986, lng: 72.0404 },
    hyderabad: { lat: 25.3960, lng: 68.3578 },
};

function normalizeCity(city) {
    return String(city || '').trim().toLowerCase();
}

function haversineKm(lat1, lng1, lat2, lng2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) *
            Math.cos(toRad(lat2)) *
            Math.sin(dLng / 2) *
            Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

function resolveCoords(city, lat, lng) {
    const nLat = Number(lat);
    const nLng = Number(lng);
    if (Number.isFinite(nLat) && Number.isFinite(nLng) && nLat !== 0 && nLng !== 0) {
        return { lat: nLat, lng: nLng };
    }
    const c = normalizeCity(city);
    if (c && CITY_COORDINATES[c]) {
        return CITY_COORDINATES[c];
    }
    for (const [key, coords] of Object.entries(CITY_COORDINATES)) {
        if (c.includes(key)) {
            return coords;
        }
    }
    return { lat: 33.5973, lng: 73.0479 };
}

function calculateDistanceInfo(customerLoc, vendorLoc) {
    const cCoords = resolveCoords(customerLoc.city, customerLoc.latitude, customerLoc.longitude);
    const vCoords = resolveCoords(vendorLoc.city, vendorLoc.latitude, vendorLoc.longitude);
    const km = Math.round(haversineKm(cCoords.lat, cCoords.lng, vCoords.lat, vCoords.lng) * 10) / 10;

    const cCity = normalizeCity(customerLoc.city);
    const vCity = normalizeCity(vendorLoc.city);
    const sameCity = Boolean(cCity && vCity && (cCity === vCity || cCity.includes(vCity) || vCity.includes(cCity)));

    return {
        distanceKm: km,
        sameCity,
        distanceLabel: sameCity ? `Same City (${vendorLoc.city}) · ~${km} km` : `${vendorLoc.city || 'Other City'} · ~${km} km`,
    };
}

const getWorkScopeForCategory = (categoryId) =>
    [1, 2, 3, 4, 5].includes(Number(categoryId)) ? 'GrayStructure' : 'Finishing';

/**
 * Evaluates vendors per material category using live VendorMaterials + VendorLaborRates + distance:
 *   - Strict category ownership: a vendor only quotes materials in their PrimaryCategoryID.
 *   - Category 2 ("Bricks, Cement, Sand & Crush") groups all 4 under one vendor.
 *   - Picks lowest total cost + nearest distance vendor per category.
 */
async function evaluateVendorsForItems({
    items,
    customerLocation,
    preferredVendorId = null,
    preferredVendorByCategory = null,
}) {
    const pool = await poolPromise;

    const res = await pool.request().query(`
        SELECT
            VP.VendorID,
            VP.UserID,
            VP.ShopName,
            VP.ShopAddress,
            VP.City,
            VP.Description,
            VP.Latitude,
            VP.Longitude,
            VP.PrimaryCategoryID,
            MC.CategoryName AS PrimaryCategoryName,
            VP.DeliveryBaseCharge,
            U.FullName AS OwnerName,
            U.Phone AS VendorPhone,
            U.Email AS VendorEmail
        FROM dbo.VendorProfiles VP
        INNER JOIN dbo.Users U ON U.UserID = VP.UserID
        LEFT JOIN dbo.MaterialCategories MC ON MC.CategoryID = VP.PrimaryCategoryID
        WHERE U.IsActive = 1
        ORDER BY VP.VendorID ASC;

        SELECT
            VM.VendorMaterialID,
            VM.VendorID,
            VM.MaterialID,
            VM.QualityID,
            VM.PricePerUnit,
            VM.AvailableQuantity,
            VM.IsAvailable,
            VM.LastUpdated,
            M.MaterialName,
            M.Unit,
            M.CategoryID,
            MC.CategoryName,
            MQ.QualityName
        FROM dbo.VendorMaterials VM
        INNER JOIN dbo.Materials M ON M.MaterialID = VM.MaterialID
        INNER JOIN dbo.MaterialCategories MC ON MC.CategoryID = M.CategoryID
        INNER JOIN dbo.MaterialQualities MQ ON MQ.QualityID = VM.QualityID
        INNER JOIN dbo.VendorProfiles VP ON VP.VendorID = VM.VendorID
        WHERE VM.IsAvailable = 1
          AND M.IsActive = 1
          AND MQ.IsActive = 1
          AND (VP.PrimaryCategoryID IS NULL OR M.CategoryID = VP.PrimaryCategoryID);

        SELECT
            VendorLaborRateID,
            VendorID,
            CategoryID,
            WorkScope,
            DehariRatePerDay,
            DehariHelperRatePerDay,
            ThekaRatePerSqFt,
            ThekaUnitLabel,
            Notes,
            IsAvailable
        FROM dbo.VendorLaborRates
        WHERE IsAvailable = 1;
    `);

    const vendorsRows = res.recordsets[0] || [];
    const vmRows = res.recordsets[1] || [];
    const laborRows = res.recordsets[2] || [];

    const laborByVendor = new Map();
    for (const lr of laborRows) {
        laborByVendor.set(lr.VendorID, {
            vendorLaborRateId: lr.VendorLaborRateID,
            vendorId: lr.VendorID,
            categoryId: lr.CategoryID,
            workScope: lr.WorkScope,
            dehariRatePerDay: Number(lr.DehariRatePerDay || 0),
            dehariHelperRatePerDay: Number(lr.DehariHelperRatePerDay || 0),
            thekaRatePerSqFt: Number(lr.ThekaRatePerSqFt || 0),
            thekaUnitLabel: lr.ThekaUnitLabel || 'sq ft',
            notes: lr.Notes || null,
        });
    }

    const vendorMaterialsByVendor = new Map();
    for (const row of vmRows) {
        if (!vendorMaterialsByVendor.has(row.VendorID)) {
            vendorMaterialsByVendor.set(row.VendorID, []);
        }
        vendorMaterialsByVendor.get(row.VendorID).push(row);
    }

    // Group requested BOQ items by CategoryID
    const categoryBuckets = new Map();
    for (const item of items) {
        const qty = Number(item.requiredQuantity ?? item.quantity ?? 0);
        if (!(qty > 0)) continue;
        const catId = Number(item.categoryId || 0);
        if (!categoryBuckets.has(catId)) {
            categoryBuckets.set(catId, {
                categoryId: catId,
                categoryName: item.categoryName || 'General Materials',
                workScope: getWorkScopeForCategory(catId),
                items: [],
            });
        }
        categoryBuckets.get(catId).items.push(item);
    }

    const vendorInfoMap = new Map();
    for (const v of vendorsRows) {
        const dist = calculateDistanceInfo(customerLocation, {
            city: v.City,
            latitude: v.Latitude,
            longitude: v.Longitude,
        });
        const baseCharge = Number(v.DeliveryBaseCharge ?? 500);
        const distanceSurcharge = dist.distanceKm > 15 ? Math.round((dist.distanceKm - 15) * 25) : 0;
        const deliveryCharges = Math.round((baseCharge + distanceSurcharge) * 100) / 100;

        vendorInfoMap.set(v.VendorID, {
            vendorId: v.VendorID,
            userId: v.UserID,
            shopName: v.ShopName,
            ownerName: v.OwnerName,
            shopAddress: v.ShopAddress,
            city: v.City,
            phone: v.VendorPhone,
            email: v.VendorEmail,
            description: v.Description,
            primaryCategoryId: v.PrimaryCategoryID,
            primaryCategoryName: v.PrimaryCategoryName,
            distanceKm: dist.distanceKm,
            sameCity: dist.sameCity,
            distanceLabel: dist.distanceLabel,
            deliveryCharges,
            laborRate: laborByVendor.get(v.VendorID) || null,
        });
    }

    const evaluateVendorListForItems = (targetItems, candidateVendors) => {
        const evals = [];
        for (const vInfo of candidateVendors) {
            const catalog = vendorMaterialsByVendor.get(vInfo.vendorId) || [];
            const byMatQual = new Map();
            const byMatOnly = new Map();
            for (const row of catalog) {
                byMatQual.set(`${row.MaterialID}:${row.QualityID}`, row);
                if (!byMatOnly.has(row.MaterialID)) byMatOnly.set(row.MaterialID, row);
            }

            const itemQuotes = [];
            let matchedCount = 0;
            let materialSubtotal = 0;

            for (const item of targetItems) {
                const qty = Number(item.requiredQuantity ?? item.quantity ?? 0);
                let match = byMatQual.get(`${item.materialId}:${item.qualityId}`);
                let fallbackQualityUsed = false;
                if (!match) {
                    match = byMatOnly.get(item.materialId);
                    if (match) fallbackQualityUsed = true;
                }
                if (match) {
                    matchedCount += 1;
                    const unitRate = Number(match.PricePerUnit);
                    const totalAmount = Math.round(qty * unitRate * 100) / 100;
                    materialSubtotal += totalAmount;
                    itemQuotes.push({
                        materialId: item.materialId,
                        qualityId: match.QualityID,
                        requestedQualityId: item.qualityId,
                        requestedQualityName: item.qualityName || match.QualityName,
                        qualityName: match.QualityName,
                        fallbackQualityUsed,
                        materialName: item.materialName || match.MaterialName,
                        categoryId: match.CategoryID,
                        categoryName: match.CategoryName,
                        floorNumber: item.floorNumber ?? null,
                        billSection: item.billSection || 'GrayStructure',
                        requiredQuantity: qty,
                        unit: item.unit || match.Unit,
                        vendorMaterialId: match.VendorMaterialID,
                        vendorId: vInfo.vendorId,
                        vendorName: vInfo.shopName,
                        unitRate,
                        totalAmount,
                        availableQuantity: Number(match.AvailableQuantity),
                        lastUpdated: match.LastUpdated,
                        inStock: Number(match.AvailableQuantity) >= qty,
                    });
                }
            }

            if (matchedCount === 0) continue;

            // Aggregate demand per MaterialID across Ground + First floor to check true stock sufficiency
            const stockMap = new Map();
            for (const q of itemQuotes) {
                const sKey = `${q.materialId}:${q.qualityId}`;
                const cur = stockMap.get(sKey) || {
                    materialId: q.materialId,
                    materialName: q.materialName,
                    qualityName: q.qualityName,
                    requestedQualityName: q.requestedQualityName,
                    fallbackQualityUsed: q.fallbackQualityUsed,
                    unit: q.unit,
                    requiredQuantity: 0,
                    availableQuantity: q.availableQuantity,
                    unitRate: q.unitRate,
                    totalAmount: 0,
                };
                cur.requiredQuantity = Math.round((cur.requiredQuantity + q.requiredQuantity) * 1000) / 1000;
                cur.totalAmount = Math.round((cur.totalAmount + q.totalAmount) * 100) / 100;
                stockMap.set(sKey, cur);
            }
            const stockDetails = [...stockMap.values()].map((sd) => {
                const inStock = sd.availableQuantity >= sd.requiredQuantity;
                const shortfall = inStock ? 0 : Math.round((sd.requiredQuantity - sd.availableQuantity) * 1000) / 1000;
                return { ...sd, inStock, shortfall };
            });

            // Sync each itemQuote.inStock with aggregated material stock
            const stockByKey = new Map(stockDetails.map((sd) => [`${sd.materialId}:${sd.qualityId}`, sd]));
            for (const q of itemQuotes) {
                const agg = stockByKey.get(`${q.materialId}:${q.qualityId}`);
                if (agg) q.inStock = agg.inStock;
            }

            const allInStock = stockDetails.every((sd) => sd.inStock);
            const exactClassMatch = stockDetails.every((sd) => !sd.fallbackQualityUsed);
            const insufficientItems = stockDetails.filter((sd) => !sd.inStock);

            const totalItems = targetItems.length;
            const coverageRatio = totalItems > 0 ? matchedCount / totalItems : 0;
            materialSubtotal = Math.round(materialSubtotal * 100) / 100;
            const grandTotal = Math.round((materialSubtotal + vInfo.deliveryCharges) * 100) / 100;

            evals.push({
                ...vInfo,
                matchedItems: matchedCount,
                totalItems,
                coveragePercent: Math.round(coverageRatio * 100),
                coverageRatio,
                allInStock,
                exactClassMatch,
                stockDetails,
                insufficientItems,
                materialSubtotal,
                grandTotal,
                itemQuotes,
            });
        }

        if (evals.length === 0) return [];

        const totals = evals.map((e) => e.grandTotal);
        const minTotal = Math.min(...totals);
        const maxTotal = Math.max(...totals);
        const minDist = Math.min(...evals.map((e) => e.distanceKm));

        for (const ev of evals) {
            const priceNorm = maxTotal > minTotal ? (ev.grandTotal - minTotal) / (maxTotal - minTotal) : 0;
            const distNorm = Math.min(ev.distanceKm, 120) / 120;
            // Prioritize full coverage, in-stock quantity, exact selected class, then 55% lowest price + 45% nearest distance
            const stockPenalty = ev.allInStock ? 0 : 5;
            const classPenalty = ev.exactClassMatch ? 0 : 2;
            ev.score = Math.round(((1 - ev.coverageRatio) * 10 + stockPenalty + classPenalty + priceNorm * 0.55 + distNorm * 0.45) * 10000) / 10000;
            ev.isLowestPrice = ev.grandTotal === minTotal;
            ev.isNearest = ev.distanceKm === minDist;
            ev.isSuggested = false;
        }

        evals.sort((a, b) => a.score - b.score || a.grandTotal - b.grandTotal);
        evals[0].isSuggested = true;
        return evals;
    };

    const allVendorInfos = [...vendorInfoMap.values()];
    const categoryVendors = [];
    const combinedItemQuotes = [];
    const selectedVendorIdsSeen = new Set();
    let totalMaterialSubtotal = 0;
    let totalDeliveryCharges = 0;

    for (const bucket of categoryBuckets.values()) {
        const candidates = allVendorInfos.filter(
            (v) => v.primaryCategoryId == null || Number(v.primaryCategoryId) === bucket.categoryId
        );
        const evals = evaluateVendorListForItems(bucket.items, candidates);
        const suggested = evals[0] || null;
        let selected = suggested;

        const prefForCat =
            preferredVendorByCategory && preferredVendorByCategory[bucket.categoryId]
                ? Number(preferredVendorByCategory[bucket.categoryId])
                : null;
        if (prefForCat) {
            const found = evals.find((e) => e.vendorId === prefForCat);
            if (found) selected = found;
        } else if (preferredVendorId) {
            const found = evals.find((e) => e.vendorId === Number(preferredVendorId));
            if (found) selected = found;
        }

        const matchedQuoteKeys = new Set();
        if (selected) {
            totalMaterialSubtotal += selected.materialSubtotal;
            if (!selectedVendorIdsSeen.has(selected.vendorId)) {
                selectedVendorIdsSeen.add(selected.vendorId);
                totalDeliveryCharges += selected.deliveryCharges;
            }
            for (const q of selected.itemQuotes) {
                combinedItemQuotes.push(q);
                matchedQuoteKeys.add(`${q.materialId}:${q.floorNumber ?? 'all'}:${q.billSection}`);
            }
        }

        // Fallback rows for unmatched items if a category currently has no vendor prices
        for (const item of bucket.items) {
            const k = `${item.materialId}:${item.floorNumber ?? 'all'}:${item.billSection || 'GrayStructure'}`;
            if (!matchedQuoteKeys.has(k)) {
                combinedItemQuotes.push({
                    materialId: item.materialId,
                    qualityId: item.qualityId,
                    qualityName: item.qualityName || 'Standard',
                    fallbackQualityUsed: false,
                    materialName: item.materialName,
                    categoryId: bucket.categoryId,
                    categoryName: bucket.categoryName,
                    floorNumber: item.floorNumber ?? null,
                    billSection: item.billSection || 'GrayStructure',
                    requiredQuantity: Number(item.requiredQuantity ?? item.quantity ?? 0),
                    unit: item.unit,
                    vendorMaterialId: null,
                    vendorId: null,
                    vendorName: 'No vendor priced yet',
                    unitRate: 0,
                    totalAmount: 0,
                    availableQuantity: 0,
                    lastUpdated: null,
                    inStock: false,
                });
            }
        }

        const stripQuotes = (ev) =>
            ev
                ? {
                      vendorId: ev.vendorId,
                      shopName: ev.shopName,
                      city: ev.city,
                      shopAddress: ev.shopAddress,
                      phone: ev.phone,
                      primaryCategoryId: ev.primaryCategoryId,
                      primaryCategoryName: ev.primaryCategoryName,
                      distanceKm: ev.distanceKm,
                      distanceLabel: ev.distanceLabel,
                      sameCity: ev.sameCity,
                      coveragePercent: ev.coveragePercent,
                      allInStock: ev.allInStock,
                      exactClassMatch: ev.exactClassMatch,
                      stockDetails: ev.stockDetails || [],
                      insufficientItems: ev.insufficientItems || [],
                      materialSubtotal: ev.materialSubtotal,
                      deliveryCharges: ev.deliveryCharges,
                      grandTotal: ev.grandTotal,
                      isNearest: ev.isNearest,
                      isLowestPrice: ev.isLowestPrice,
                      isSuggested: ev.isSuggested,
                      laborRate: ev.laborRate,
                  }
                : null;

        categoryVendors.push({
            categoryId: bucket.categoryId,
            categoryName: bucket.categoryName,
            workScope: bucket.workScope,
            suggestedVendor: stripQuotes(suggested),
            selectedVendor: stripQuotes(selected),
            vendors: evals.map(stripQuotes),
        });
    }

    totalMaterialSubtotal = Math.round(totalMaterialSubtotal * 100) / 100;
    totalDeliveryCharges = Math.round(totalDeliveryCharges * 100) / 100;
    const combinedGrandTotal = Math.round((totalMaterialSubtotal + totalDeliveryCharges) * 100) / 100;

    // Primary suggested/active vendor summary (prefer Category 2 Bricks/Cement/Sand/Crush vendor)
    const primaryCatEntry =
        categoryVendors.find((c) => Number(c.categoryId) === 2 && c.selectedVendor) ||
        categoryVendors.find((c) => c.selectedVendor);

    const activeVendor = {
        ...(primaryCatEntry?.selectedVendor || {
            vendorId: null,
            shopName: 'Category-Matched Vendors',
            city: customerLocation.city || 'Rawalpindi',
            shopAddress: 'Verified Local Vendors',
            distanceKm: 0,
            distanceLabel: 'Nearest per category',
            sameCity: true,
            isNearest: true,
            isLowestPrice: true,
        }),
        materialSubtotal: totalMaterialSubtotal,
        deliveryCharges: totalDeliveryCharges,
        grandTotal: combinedGrandTotal,
        itemQuotes: combinedItemQuotes,
    };

    const suggestedVendor = {
        ...(primaryCatEntry?.suggestedVendor || activeVendor),
        materialSubtotal: totalMaterialSubtotal,
        deliveryCharges: totalDeliveryCharges,
        grandTotal: combinedGrandTotal,
        itemQuotes: combinedItemQuotes,
    };

    const selectedNames = [
        ...new Set(categoryVendors.filter((c) => c.selectedVendor).map((c) => `${c.selectedVendor.shopName} (${c.categoryName})`)),
    ];
    const suggestionReason =
        selectedNames.length > 0
            ? `Matched nearest & lowest-rate vendor per category (${categoryVendors.length} categories). Primary supplier: ${
                  primaryCatEntry?.suggestedVendor?.shopName || selectedNames[0]
              }.`
            : 'No matching vendor pricing available yet.';

    return {
        suggestedVendor,
        activeVendor,
        categoryVendors,
        vendors: primaryCatEntry ? primaryCatEntry.vendors : [],
        suggestionReason,
    };
}

module.exports = {
    calculateDistanceInfo,
    evaluateVendorsForItems,
};
