import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { UnitMotion } from '../src/render/app/unit-motion';
import { Simulation } from '../src/simulation/simulation';

describe('cosmetic unit motion', () => {
  it('blends a stance change and snaps when reduced motion is on', () => {
    const unit = new Simulation(3).state.units[0]!;
    const model = (height: number) => {
      const group = new THREE.Group(), joint = new THREE.Object3D();
      joint.userData.joint = 'head';
      joint.position.y = height;
      group.add(joint);
      return group;
    };
    const standing = model(.63), prone = model(.14);
    const pose = new UnitMotion(prone, new UnitMotion(standing));
    pose.update(prone, unit, false, false, 0, .1, false, false);
    expect(prone.children[0]!.position.y).toBeCloseTo(.385);
    pose.update(prone, unit, false, false, 0, 0, true, true);
    expect(prone.children[0]!.position.y).toBeCloseTo(.14);
  });

  it('rolls wheels by distance and preserves the vehicle anchor', () => {
    const unit = new Simulation(3).state.units[0]!;
    const group = new THREE.Group(), wheel = new THREE.Object3D();
    wheel.userData.joint = 'wheel';
    group.add(wheel);
    const pose = new UnitMotion(group);
    pose.update(group, unit, true, true, 0, 0, true, false);
    group.position.x = .13;
    pose.update(group, unit, true, true, 1, .05, true, false);
    expect(wheel.rotation.x).toBeCloseTo(-1);
    expect(group.position.toArray()).toEqual([.13, 0, 0]);
    pose.update(group, unit, true, true, 1, .05, true, true);
    expect(wheel.rotation.x).toBe(0);
  });
});
