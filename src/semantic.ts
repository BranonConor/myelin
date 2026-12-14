import { errorDiagnostic } from "./diagnostics.js";
import type {
  Diagnostic,
  Expression,
  RuntimeValue,
  SourceSpan,
  TypeNode,
} from "./types.js";

export class EvaluationFailure extends Error {
  constructor() {
    super("Expression produced a non-finite number.");
  }
}

export interface TypeEnvironment {
  names: Map<string, TypeNode>;
  diagnostics: Diagnostic[];
  allowChanged?: boolean;
  stateNames?: Set<string>;
  constantOnly?: boolean;
}

export interface EvaluationEnvironment {
  read(name: string): RuntimeValue | undefined;
  changed?(name: string): boolean;
}

export function scalarType(name: "string" | "number" | "boolean", span: SourceSpan): TypeNode {
  return { kind: "scalar", name, span };
}

export function optionalType(inner: TypeNode, span = inner.span): TypeNode {
  return inner.kind === "optional" ? inner : { kind: "optional", inner, span };
}

export function typeName(type: TypeNode | undefined): string {
  if (!type) return "unknown";
  switch (type.kind) {
    case "scalar": return type.name;
    case "list": return `list<${typeName(type.element)}>`;
    case "record": return `record { ${type.fields.map((field) => `${field.name}: ${typeName(field.type)}`).join(", ")} }`;
    case "optional": return `${typeName(type.inner)}?`;
  }
}

export function sameType(left: TypeNode | undefined, right: TypeNode | undefined): boolean {
  if (!left || !right || left.kind !== right.kind) return false;
  switch (left.kind) {
    case "scalar": return right.kind === "scalar" && left.name === right.name;
    case "list": return right.kind === "list" && sameType(left.element, right.element);
    case "record":
      return right.kind === "record"
        && left.fields.length === right.fields.length
        && left.fields.every((field) => {
          const other = right.fields.find((candidate) => candidate.name === field.name);
          return other && sameType(field.type, other.type);
        });
    case "optional": return right.kind === "optional" && sameType(left.inner, right.inner);
  }
}

export function assignable(actual: TypeNode | undefined, expected: TypeNode | undefined): boolean {
  if (!actual || !expected) return false;
  if (sameType(actual, expected)) return true;
  return expected.kind === "optional" && sameType(actual, expected.inner);
}

export function checkExpression(
  expression: Expression,
  environment: TypeEnvironment,
  expected?: TypeNode,
): TypeNode | undefined {
  switch (expression.kind) {
    case "literal":
      return scalarType(typeof expression.value as "string" | "number" | "boolean", expression.span);
    case "none":
      if (expected?.kind === "optional") return expected;
      environment.diagnostics.push(errorDiagnostic("MYL3003", "`none` requires an expected optional type.", expression.span));
      return undefined;
    case "name": {
      const type = environment.names.get(expression.name);
      if (!type) {
        environment.diagnostics.push(errorDiagnostic("MYL3001", `Unknown expression name \`${expression.name}\`.`, expression.span));
        return undefined;
      }
      if (environment.constantOnly) {
        environment.diagnostics.push(errorDiagnostic("MYL3012", "Static and initial expressions may not reference runtime names.", expression.span));
      }
      return type;
    }
    case "list": {
      if (expression.items.length === 0) {
        if (expected?.kind === "list") return expected;
        environment.diagnostics.push(errorDiagnostic("MYL3003", "An empty list requires an expected list type.", expression.span));
        return undefined;
      }
      let elementType = expected?.kind === "list" ? expected.element : undefined;
      let inferredItem: Expression | undefined;
      if (!elementType) {
        inferredItem = expression.items.find((item) => item.kind !== "none");
        elementType = inferredItem ? checkExpression(inferredItem, environment) : undefined;
        if (expression.items.some((item) => item.kind === "none") && elementType) {
          elementType = optionalType(elementType, expression.span);
        }
      }
      for (const item of expression.items) {
        const itemType = item === inferredItem
          ? (elementType?.kind === "optional" ? elementType.inner : elementType)
          : checkExpression(item, environment, elementType);
        elementType = joinTypes(elementType, itemType, item.span, environment.diagnostics, "MYL3003");
      }
      return elementType ? { kind: "list", element: elementType, span: expression.span } : undefined;
    }
    case "record": {
      const seen = new Set<string>();
      const fields: TypeNode extends never ? never : Array<{ name: string; type: TypeNode; span: SourceSpan }> = [];
      for (const field of expression.fields) {
        if (seen.has(field.name)) environment.diagnostics.push(errorDiagnostic("MYL3002", `Duplicate record field \`${field.name}\`.`, field.span));
        seen.add(field.name);
        const expectedField = expected?.kind === "record"
          ? expected.fields.find((candidate) => candidate.name === field.name)?.type
          : undefined;
        const type = checkExpression(field.value, environment, expectedField);
        if (type) fields.push({ name: field.name, type, span: field.span });
      }
      return { kind: "record", fields, span: expression.span };
    }
    case "interpolation":
      for (const part of expression.parts) {
        if (typeof part === "string") continue;
        const type = checkExpression(part, environment);
        if (!isScalar(type, "string")) {
          environment.diagnostics.push(errorDiagnostic("MYL3017", "Interpolation expressions must have type `string`.", part.span));
        }
      }
      return scalarType("string", expression.span);
    case "unary": {
      const operand = checkExpression(expression.operand, environment);
      const required = expression.operator === "not" ? "boolean" : "number";
      if (!isScalar(operand, required)) {
        environment.diagnostics.push(errorDiagnostic("MYL3005", `Unary \`${expression.operator}\` is not defined for ${typeName(operand)}.`, expression.operatorSpan));
      }
      return scalarType(required, expression.span);
    }
    case "binary":
      return checkBinary(expression, environment, expected);
    case "conditional": {
      const condition = checkExpression(expression.condition, environment);
      if (!isScalar(condition, "boolean")) {
        environment.diagnostics.push(errorDiagnostic("MYL3004", "Conditional expressions require a boolean condition.", expression.condition.span));
      }
      const thenEnvironment = narrowedEnvironment(environment, expression.condition, true);
      const elseEnvironment = narrowedEnvironment(environment, expression.condition, false);
      if (!expected && expression.then.kind === "none" && expression.else.kind !== "none") {
        const elseType = checkExpression(expression.else, elseEnvironment);
        const thenType = checkExpression(expression.then, thenEnvironment, elseType ? optionalType(elseType, expression.then.span) : undefined);
        return joinTypes(thenType, elseType, expression.span, environment.diagnostics, "MYL3010");
      }
      if (!expected && expression.else.kind === "none" && expression.then.kind !== "none") {
        const thenType = checkExpression(expression.then, thenEnvironment);
        const elseType = checkExpression(expression.else, elseEnvironment, thenType ? optionalType(thenType, expression.else.span) : undefined);
        return joinTypes(thenType, elseType, expression.span, environment.diagnostics, "MYL3010");
      }
      const thenType = checkExpression(expression.then, thenEnvironment, expected);
      const elseType = checkExpression(expression.else, elseEnvironment, expected);
      return joinTypes(thenType, elseType, expression.span, environment.diagnostics, "MYL3010");
    }
    case "is-none": {
      const value = checkExpression(expression.value, environment);
      if (value?.kind !== "optional") {
        environment.diagnostics.push(errorDiagnostic("MYL3005", "`is none` requires an optional value.", expression.operatorSpan));
      }
      return scalarType("boolean", expression.span);
    }
    case "member": {
      const object = checkExpression(expression.object, environment);
      if (expression.safe) {
        if (object?.kind !== "optional" || object.inner.kind !== "record") {
          environment.diagnostics.push(errorDiagnostic("MYL3005", "Safe access requires an optional record.", expression.fieldSpan));
          return undefined;
        }
        const field = object.inner.fields.find((candidate) => candidate.name === expression.field);
        if (!field) {
          environment.diagnostics.push(errorDiagnostic("MYL3001", `Unknown record field \`${expression.field}\`.`, expression.fieldSpan));
          return undefined;
        }
        return optionalType(field.type, expression.span);
      }
      if (object?.kind === "optional") {
        environment.diagnostics.push(errorDiagnostic("MYL3006", "Optional values require narrowing, safe access, or `??`.", expression.object.span));
        return undefined;
      }
      if (object?.kind !== "record") {
        environment.diagnostics.push(errorDiagnostic("MYL3005", "Field access requires a record.", expression.fieldSpan));
        return undefined;
      }
      const field = object.fields.find((candidate) => candidate.name === expression.field);
      if (!field) {
        environment.diagnostics.push(errorDiagnostic("MYL3001", `Unknown record field \`${expression.field}\`.`, expression.fieldSpan));
        return undefined;
      }
      return field.type;
    }
    case "index": {
      const object = checkExpression(expression.object, environment);
      const index = checkExpression(expression.index, environment);
      if (!isScalar(index, "number")) {
        environment.diagnostics.push(errorDiagnostic("MYL3009", "List indices must have type `number`.", expression.index.span));
      }
      if (object?.kind !== "list") {
        environment.diagnostics.push(errorDiagnostic("MYL3005", "Indexing requires a list.", expression.object.span));
        return undefined;
      }
      return optionalType(object.element, expression.span);
    }
    case "call":
      return checkCall(expression, environment);
  }
}

function checkBinary(
  expression: Extract<Expression, { kind: "binary" }>,
  environment: TypeEnvironment,
  expected?: TypeNode,
): TypeNode | undefined {
  const left = checkExpression(expression.left, environment);
  const rightEnvironment = ["and", "or", "implies"].includes(expression.operator)
    ? narrowedEnvironment(environment, expression.left, expression.operator !== "or")
    : environment;
  const right = checkExpression(expression.right, rightEnvironment, expression.operator === "??" && left?.kind === "optional" ? left.inner : expected);
  if (!["??", "==", "!="].includes(expression.operator) && (left?.kind === "optional" || right?.kind === "optional")) {
    if (left?.kind === "optional") environment.diagnostics.push(errorDiagnostic("MYL3006", "Optional values require narrowing, safe access, or `??`.", expression.left.span));
    if (right?.kind === "optional") environment.diagnostics.push(errorDiagnostic("MYL3006", "Optional values require narrowing, safe access, or `??`.", expression.right.span));
    if (["and", "or", "implies", "<", "<=", ">", ">="].includes(expression.operator)) return scalarType("boolean", expression.span);
    return scalarType("number", expression.span);
  }
  if (["and", "or", "implies"].includes(expression.operator)) {
    if (!isScalar(left, "boolean") || !isScalar(right, "boolean")) {
      environment.diagnostics.push(errorDiagnostic("MYL3005", `\`${expression.operator}\` requires boolean operands.`, expression.operatorSpan));
    }
    return scalarType("boolean", expression.span);
  }
  if (["+", "-", "*"].includes(expression.operator)) {
    if (!isScalar(left, "number") || !isScalar(right, "number")) {
      environment.diagnostics.push(errorDiagnostic("MYL3005", `\`${expression.operator}\` requires number operands.`, expression.operatorSpan));
    }
    return scalarType("number", expression.span);
  }
  if (["<", "<=", ">", ">="].includes(expression.operator)) {
    if (!isScalar(left, "number") || !isScalar(right, "number")) {
      environment.diagnostics.push(errorDiagnostic("MYL3005", `\`${expression.operator}\` requires number operands.`, expression.operatorSpan));
    }
    return scalarType("boolean", expression.span);
  }
  if (expression.operator === "==" || expression.operator === "!=") {
    if (!sameType(left, right)) {
      environment.diagnostics.push(errorDiagnostic("MYL3005", "Equality operands must have identical types.", expression.operatorSpan));
    }
    return scalarType("boolean", expression.span);
  }
  if (expression.operator === "??") {
    if (left?.kind !== "optional") {
      environment.diagnostics.push(errorDiagnostic("MYL3005", "The left operand of `??` must be optional.", expression.left.span));
      return right;
    }
    if (!sameType(left.inner, right)) {
      environment.diagnostics.push(errorDiagnostic("MYL3003", `Fallback type ${typeName(right)} does not match ${typeName(left.inner)}.`, expression.right.span));
    }
    return left.inner;
  }
  return undefined;
}

function checkCall(
  expression: Extract<Expression, { kind: "call" }>,
  environment: TypeEnvironment,
): TypeNode | undefined {
  if (expression.callee === "changed" && environment.allowChanged) {
    const argument = expression.args[0];
    if (expression.args.length !== 1 || argument?.kind !== "name" || !environment.stateNames?.has(argument.name)) {
      environment.diagnostics.push(errorDiagnostic("MYL3003", "`changed` requires one unqualified state name.", expression.span));
    }
    return scalarType("boolean", expression.span);
  }
  const args = expression.args.map((argument) => checkExpression(argument, environment));
  const number = (index: number): boolean => isScalar(args[index], "number");
  const string = (index: number): boolean => isScalar(args[index], "string");
  let valid = true;
  let result: TypeNode | undefined;
  switch (expression.callee) {
    case "length":
      valid = args.length === 1 && (string(0) || args[0]?.kind === "list");
      result = scalarType("number", expression.span);
      break;
    case "contains":
      valid = args.length === 2 && (
        (string(0) && string(1))
        || (args[0]?.kind === "list" && sameType(args[0].element, args[1]))
      );
      result = scalarType("boolean", expression.span);
      break;
    case "startsWith":
    case "endsWith":
      valid = args.length === 2 && string(0) && string(1);
      result = scalarType("boolean", expression.span);
      break;
    case "trim":
      valid = args.length === 1 && string(0);
      result = scalarType("string", expression.span);
      break;
    case "abs":
    case "round":
      valid = args.length === 1 && number(0);
      result = scalarType("number", expression.span);
      break;
    case "min":
    case "max":
      valid = args.length === 2 && number(0) && number(1);
      result = scalarType("number", expression.span);
      break;
    default:
      environment.diagnostics.push(errorDiagnostic("MYL3007", `Function \`${expression.callee}\` is unavailable in pure 0.2 expressions.`, expression.calleeSpan));
      return undefined;
  }
  if (!valid) environment.diagnostics.push(errorDiagnostic("MYL3003", `Arguments do not match \`${expression.callee}\`.`, expression.span));
  return result;
}

function joinTypes(
  left: TypeNode | undefined,
  right: TypeNode | undefined,
  span: SourceSpan,
  diagnostics: Diagnostic[],
  code: string,
): TypeNode | undefined {
  if (!left) return right;
  if (!right) return left;
  if (sameType(left, right)) return left;
  if (left.kind === "optional" && sameType(left.inner, right)) return left;
  if (right.kind === "optional" && sameType(right.inner, left)) return right;
  diagnostics.push(errorDiagnostic(code, `Incompatible types ${typeName(left)} and ${typeName(right)}.`, span));
  return undefined;
}

function narrowedEnvironment(environment: TypeEnvironment, expression: Expression, truthy: boolean): TypeEnvironment {
  const names = new Map(environment.names);
  if (expression.kind === "is-none" && expression.value.kind === "name") {
    const type = names.get(expression.value.name);
    const provesPresent = expression.negated === truthy;
    if (provesPresent && type?.kind === "optional") names.set(expression.value.name, type.inner);
  }
  return { ...environment, names };
}

function isScalar(type: TypeNode | undefined, name: string): boolean {
  return type?.kind === "scalar" && type.name === name;
}

export function evaluateExpression(expression: Expression, environment: EvaluationEnvironment): RuntimeValue {
  switch (expression.kind) {
    case "literal": return expression.value;
    case "none": return null;
    case "name": return environment.read(expression.name) ?? null;
    case "list": return expression.items.map((item) => evaluateExpression(item, environment));
    case "record": return Object.fromEntries(expression.fields.map((field) => [field.name, evaluateExpression(field.value, environment)]));
    case "interpolation": return expression.parts.map((part) => typeof part === "string" ? part : String(evaluateExpression(part, environment))).join("");
    case "unary": {
      const value = evaluateExpression(expression.operand, environment);
      if (expression.operator === "not") return !value;
      return finite(-Number(value));
    }
    case "binary": {
      const left = evaluateExpression(expression.left, environment);
      if (expression.operator === "and") return Boolean(left) && Boolean(evaluateExpression(expression.right, environment));
      if (expression.operator === "or") return Boolean(left) || Boolean(evaluateExpression(expression.right, environment));
      if (expression.operator === "implies") return !left || Boolean(evaluateExpression(expression.right, environment));
      if (expression.operator === "??") return left === null ? evaluateExpression(expression.right, environment) : left;
      const right = evaluateExpression(expression.right, environment);
      switch (expression.operator) {
        case "+": return finite(Number(left) + Number(right));
        case "-": return finite(Number(left) - Number(right));
        case "*": return finite(Number(left) * Number(right));
        case "==": return structuralEqual(left, right);
        case "!=": return !structuralEqual(left, right);
        case "<": return Number(left) < Number(right);
        case "<=": return Number(left) <= Number(right);
        case ">": return Number(left) > Number(right);
        case ">=": return Number(left) >= Number(right);
      }
    }
    case "conditional":
      return evaluateExpression(expression.condition, environment)
        ? evaluateExpression(expression.then, environment)
        : evaluateExpression(expression.else, environment);
    case "is-none":
      return expression.negated
        ? evaluateExpression(expression.value, environment) !== null
        : evaluateExpression(expression.value, environment) === null;
    case "member": {
      const object = evaluateExpression(expression.object, environment);
      if (object === null && expression.safe) return null;
      return typeof object === "object" && object !== null && !Array.isArray(object)
        ? object[expression.field] ?? null
        : null;
    }
    case "index": {
      const object = evaluateExpression(expression.object, environment);
      const index = evaluateExpression(expression.index, environment);
      return Array.isArray(object) && typeof index === "number" && Number.isInteger(index) && index >= 0 && index < object.length
        ? object[index]!
        : null;
    }
    case "call": {
      if (expression.callee === "changed" && expression.args[0]?.kind === "name") {
        return environment.changed?.(expression.args[0].name) ?? false;
      }
      const args = expression.args.map((argument) => evaluateExpression(argument, environment));
      switch (expression.callee) {
        case "length": return typeof args[0] === "string" ? Array.from(args[0]).length : (args[0] as RuntimeValue[]).length;
        case "contains":
          return typeof args[0] === "string"
            ? scalarContains(args[0], String(args[1]))
            : (args[0] as RuntimeValue[]).some((value) => structuralEqual(value, args[1]!));
        case "startsWith": return scalarString(args[0]).startsWith(scalarString(args[1]));
        case "endsWith": return scalarString(args[0]).endsWith(scalarString(args[1]));
        case "trim": return scalarString(args[0]).replace(/^[\u0009-\u000d\u0020]+|[\u0009-\u000d\u0020]+$/gu, "");
        case "abs": return finite(Math.abs(Number(args[0])));
        case "min": return finite(Math.min(Number(args[0]), Number(args[1])));
        case "max": return finite(Math.max(Number(args[0]), Number(args[1])));
        case "round": return finite(Math.floor(Number(args[0]) + 0.5));
        default: return null;
      }
    }
  }
}

export function structuralEqual(left: RuntimeValue, right: RuntimeValue): boolean {
  if (typeof left === "number" && typeof right === "number") return Object.is(left, right) || left === right;
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, index) => structuralEqual(value, right[index]!));
  }
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    return leftKeys.length === rightKeys.length
      && leftKeys.every((key, index) => key === rightKeys[index] && structuralEqual(left[key]!, right[key]!));
  }
  return false;
}

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new EvaluationFailure();
  return value;
}

function scalarString(value: RuntimeValue | undefined): string {
  return typeof value === "string" ? Array.from(value).join("") : "";
}

function scalarContains(value: string, search: string): boolean {
  return Array.from(value).join("").includes(Array.from(search).join(""));
}

function isRecord(value: RuntimeValue): value is { [key: string]: RuntimeValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
