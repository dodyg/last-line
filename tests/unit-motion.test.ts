import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { UnitMotion } from '../src/render/app/unit-motion';
import { Simulation } from '../src/simulation/simulation';

describe('cosmetic unit motion', () => {
  it('keeps headwear aligned during idle glances and stops when targeting or reducing motion', () => {
    const unit = new Simulation(3).state.units[0]!;
    unit.targetId = null;
    const root = new THREE.Group(), head = new THREE.Object3D(), helmet = new THREE.Object3D();
    head.userData.joint = 'head';
    helmet.userData.joint = 'helmet';
    helmet.position.y = .018;
    root.add(head, helmet);
    const pose = new UnitMotion(root);
    pose.update(root, unit, false, false, 1, .1, true, false);
    expect(head.rotation.y).not.toBeCloseTo(0);
    expect(helmet.rotation.y).toBe(head.rotation.y);
    expect(helmet.position.y - head.position.y).toBeCloseTo(.018);
    unit.targetId = 42;
    pose.update(root, unit, false, false, 2, .1, true, false);
    expect(head.rotation.y).toBe(0);
    unit.targetId = null;
    pose.update(root, unit, false, false, 3, .1, true, true);
    expect(head.rotation.y).toBe(0);
    expect(head.position.length()).toBe(0);
  });

  it('alternates arm and leg reach while crawling without moving the root', () => {
    const unit = new Simulation(3).state.units[0]!;
    unit.path = [{ x: 1, y: 1 }];
    const root = new THREE.Group(), arm = new THREE.Object3D(), leg = new THREE.Object3D();
    root.userData.stance = 'prone';
    arm.userData = { joint: 'arm:1', armSide: 1 };
    leg.userData = { joint: 'leg:1', strideSide: 1 };
    root.add(arm, leg);
    const pose = new UnitMotion(root);
    pose.update(root, unit, false, true, 1, .1, true, false);
    expect(arm.position.z * leg.position.z).toBeLessThan(0);
    root.position.x = .2;
    pose.update(root, unit, false, true, 2, .1, true, true);
    expect(arm.position.z).toBe(0);
    expect(leg.position.z).toBe(0);
    expect(root.position.x).toBe(.2);
  });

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
