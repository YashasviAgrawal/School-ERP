/**
 * How "assigned" scope is resolved for a permission (doc: "On which data?
 * The person's assignments set the scope"):
 *  - class_teacher: only sections where the person is the class teacher
 *  - section:       sections where the person is class teacher OR teaches any subject
 *  - subject:       class teacher of the section (any subject) OR subject teacher of that subject
 */
export type AssignedRule = "class_teacher" | "section" | "subject";

export type PermissionDef = {
  key: string;
  label: string;
  description?: string;
  /** If set, the permission can be granted with scope "assigned only". */
  assigned?: AssignedRule;
};

export type ModuleDef = {
  key: string;
  name: string;
  description: string;
  /** lucide icon name, resolved on the client */
  icon: string;
  /** Core modules are always on and cannot be switched off per school. */
  core?: boolean;
  /** Later phase: shown as "coming soon". */
  comingSoon?: boolean;
  permissions: PermissionDef[];
};

export type PermissionScope = "school" | "assigned";
