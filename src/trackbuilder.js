import * as THREE from 'three';

export function buildStraightTrack (tileModel, tileCount = 5) {
    const track = new THREE.Group();
    track.name = 'Practice straight';

    //masure tile along X, the direction its road runs
    const bounds = new THREE.Box3().setFromObject(tileModel);
    const tileLength = bounds.max.x - bounds.min.x;

    for (let index = 0; index < tileCount; index++) {
        //each copy has its own positiona nd roation
        const tile = tileModel.clone(true);


        //center the complete road around the world origion
        const offset = index - (tileCount - 1) / 2;

        //wrapper preserves any transfoerms indside the imported model
        const placement = new THREE.Group();
        placement.position.x = offset * tileLength;
        placement.add(tile);
        track.add(placement);

    }

    return track;

}
