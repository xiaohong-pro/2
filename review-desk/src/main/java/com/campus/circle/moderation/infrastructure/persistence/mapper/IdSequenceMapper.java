package com.campus.circle.moderation.infrastructure.persistence.mapper;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** id_sequence 表 Mapper。 */
public interface IdSequenceMapper {

    @Update("UPDATE id_sequence SET next_val = next_val + 1 WHERE seq_name = #{name}")
    int increment(@Param("name") String name);

    @Select("SELECT next_val FROM id_sequence WHERE seq_name = #{name}")
    Long current(@Param("name") String name);
}
