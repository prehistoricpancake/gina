import api from '@forge/api';

export interface DevelopmentArtifact {
    __typename: string;
    title?: string;
    status?: string;
    url?: string;
    containerId?: string;
    name?: string;
}

export interface GraphDevArtifactsResult {
    // null means the Graph query itself failed or returned unusable data
    // (see the null-edge bug below) - treat this as "no code data connected",
    // never as "confirmed no pull requests exist".
    artifacts: DevelopmentArtifact[] | null;
    errors?: unknown[];
}

// Tier B: as the user, never as the app - Forge apps cannot call the
// Teamwork Graph API "as app" at all (confirmed against the current
// requestTeamworkGraph reference: "Forge apps can't call the Teamwork Graph
// API as the app"). This only works from a live user invocation (a Rovo
// agent/mcp action, or a Custom UI resolver) - never from a scheduled
// trigger, which the platform explicitly runs with no user context.
export async function getDevelopmentArtifacts(issueId: string, cloudId: string): Promise<GraphDevArtifactsResult> {
    const issueAri = `ari:cloud:jira:${cloudId}:issue/${issueId}`;
    const query = `
        query gina_workSyncDevArtifacts($id: ID!) {
            jiraWorkItemDevelopmentArtifacts(id: $id, first: 10) {
                edges {
                    node {
                        __typename
                        ... on ExternalPullRequest {
                            title
                            status
                            url
                            containerId
                        }
                        ... on ExternalRepository {
                            name
                        }
                    }
                }
            }
        }
    `;

    const res = await api.asUser().requestTeamworkGraph(query, { id: issueAri });
    const body = await res.json();
    const edges: Array<{ node: DevelopmentArtifact | null }> = body?.data?.jiraWorkItemDevelopmentArtifacts?.edges ?? [];

    // Spike S2's confirmed platform bug: when an issue mixes real VCS links
    // with legacy synthetic linked-work-items, every edge's `node` resolves
    // to null and the response carries a NullValueInNonNullableField error,
    // even though the edge count is real. An empty list (genuinely zero
    // edges) is a clean, trustworthy "no linked development work" - only an
    // all-null *non-empty* list means the data is unusable.
    if (edges.length > 0 && edges.every((e) => e?.node == null)) {
        return { artifacts: null, errors: body?.errors };
    }

    const artifacts = edges.map((e) => e.node).filter((n): n is DevelopmentArtifact => n != null);
    return { artifacts, errors: body?.errors };
}
