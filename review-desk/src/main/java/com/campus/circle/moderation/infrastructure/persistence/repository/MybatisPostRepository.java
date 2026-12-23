package com.campus.circle.moderation.infrastructure.persistence.repository;

import com.campus.circle.moderation.application.port.out.PostRepository;
import com.campus.circle.moderation.domain.enums.Action;
import com.campus.circle.moderation.domain.model.Post;
import com.campus.circle.moderation.infrastructure.persistence.mapper.PostMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.PostPO;
import org.springframework.stereotype.Repository;

import java.util.Optional;

/** 帖子快照仓储实现：不可见状态用 REJECT 处置写回领域对象，保持领域语义一致。 */
@Repository
public class MybatisPostRepository implements PostRepository {

    private final PostMapper mapper;

    public MybatisPostRepository(PostMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public Optional<Post> find(Long postId, int contentVersion) {
        return Optional.ofNullable(mapper.selectOne(postId, contentVersion)).map(this::toDomain);
    }

    @Override
    public void insert(Post post, int contentVersion) {
        PostPO po = new PostPO();
        po.postId = post.getPostId();
        po.contentVersion = contentVersion;
        po.authorId = post.getAuthorId();
        po.contentType = post.getContentType();
        po.content = post.getContent();
        po.publishTime = post.getPublishTime() == null ? java.time.LocalDateTime.now() : post.getPublishTime();
        po.visible = post.isVisible();
        mapper.insert(po);
    }

    @Override
    public void updateVisibility(Post post, int contentVersion) {
        mapper.updateVisibility(post.getPostId(), contentVersion, post.isVisible());
    }

    private Post toDomain(PostPO po) {
        Post post = new Post(po.postId, po.authorId, po.contentType, po.content, po.publishTime);
        if (!Boolean.TRUE.equals(po.visible)) {
            post.applyDisposition(Action.REJECT);
        }
        return post;
    }
}
