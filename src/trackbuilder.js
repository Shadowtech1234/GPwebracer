import * as THREE from 'three';

export function buildStraightTrack (tileModel, tileCount = 5) {
    const track = new THREE.Group();
    track.name = 'Practice straight';

    //masure tile along X, the direction its road runs
    const bounds = new THREE.Box3().setFromObject(tileModel);

}