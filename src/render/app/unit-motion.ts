import * as THREE from 'three';
import type { Unit } from '../../simulation/types';

interface Joint {
  node: THREE.Object3D;
  rest: THREE.Vector3;
  pitch: number;
  from?: THREE.Vector3;
  fromPitch?: number;
}

/** Render-only joint poses. The root stays anchored to the simulation and terrain. */
export class UnitMotion {
  private joints: Joint[] = [];
  private blend = 1;
  private travel = 0;
  private lastYaw?: number;
  private lean = 0;
  private lastX?: number;
  private lastZ = 0;

  constructor(root: THREE.Group, previous?: UnitMotion) {
    for (const node of root.children) {
      if (!node.userData.joint) continue;
      const old = previous?.joints.find(j => j.node.userData.joint === node.userData.joint);
      this.joints.push({ node, rest: node.position.clone(), pitch: node.rotation.x,
        from: old?.node.position.clone(), fromPitch: old?.node.rotation.x });
      if (old) this.blend = 0;
    }
  }

  update(root: THREE.Group, unit: Unit, vehicle: boolean, moving: boolean, time: number, dt: number, detail: boolean, reduced: boolean): void {
    const { x, z } = root.position;
    if (this.lastX !== undefined && moving && !reduced) this.travel += Math.min(.25, Math.hypot(x - this.lastX, z - this.lastZ));
    this.lastX = x; this.lastZ = z;
    this.blend = reduced ? 1 : Math.min(1, this.blend + dt * 5);
    const blend = this.blend ** 2 * (3 - 2 * this.blend);
    if (vehicle) {
      const yaw = root.rotation.y;
      const turn = Math.sin(yaw - (this.lastYaw ?? yaw));
      this.lastYaw = yaw;
      this.lean = reduced || !detail ? 0 : THREE.MathUtils.lerp(this.lean, moving ? turn * .16 : 0, Math.min(1, dt * 9));
      root.rotation.z += this.lean;
      const bounce = reduced || !detail ? 0 : moving ? .014 * Math.sin(this.travel * 8) : .002 * Math.sin(time * 21 + unit.id);
      for (const { node, rest } of this.joints) {
        if (node.userData.joint === 'chassis') node.position.y = rest.y + bounce;
        else if (node.userData.treads) node.position.z = rest.z + (reduced ? 0 : this.travel % .12 - .06);
        else node.rotation.x = reduced ? 0 : -this.travel / .13;
      }
      return;
    }
    const prone = root.userData.stance === 'prone';
    const running = unit.running || unit.movementPace === 'run';
    const tired = (unit.stamina ?? 1) < .25;
    const wounded = unit.health < 40;
    const active = moving && !reduced && !unit.pinned && unit.path.length > 0;
    const phase = this.travel * (running ? 5.8 : 8) + unit.id;
    const swing = active ? Math.sin(phase) * (running ? .86 : .34) : 0;
    const close = detail && !reduced && !prone;
    const breath = close ? Math.sin(time * (tired ? 4 : 2.4) + unit.id) * (tired ? .023 : .009) : 0;
    const lift = close ? breath + Math.abs(swing) * .04 - (wounded || tired ? .045 : 0) : 0;
    for (const joint of this.joints) {
      const { node, rest, pitch } = joint;
      node.position.copy(rest);
      node.rotation.x = pitch;
      const side = node.userData.strideSide;
      if (side) {
        const angle = side * swing * (wounded && side < 0 ? .5 : 1);
        node.rotation.x += prone ? angle * .18 : angle;
        node.position.z -= angle * .13;
        node.position.y += Math.max(0, Math.cos(phase) * side) * Math.abs(angle) * .11;
      } else {
        node.position.y += lift;
        if (node.userData.armSide) node.rotation.x -= swing * node.userData.armSide * .3;
        else if (node.userData.joint === 'torso') node.rotation.x -= close ? (active && running ? .16 : wounded ? .12 : 0) : 0;
        else node.position.x += close ? .018 * Math.sin(time * 1.1 + unit.id) : 0;
      }
      if (blend < 1 && joint.from) {
        node.position.lerp(joint.from, 1 - blend);
        node.rotation.x = THREE.MathUtils.lerp(joint.fromPitch!, node.rotation.x, blend);
      }
    }
  }
}
